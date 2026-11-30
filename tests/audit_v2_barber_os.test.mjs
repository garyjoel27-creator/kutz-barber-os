import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from './helpers/testHarness.mjs';
import bookingHandler from '../netlify/functions/booking.js';
import syncHandler from '../netlify/functions/sync.js';
import {
  getShopConfig,
  setShopConfig,
  setShopClients,
  getShopClients,
  getShopAppointments,
  resetMemoryStore,
} from '../netlify/functions/lib/blobsClient.js';
import { mergeSyncedClients } from '../src/lib/syncService.js';
import {
  resolveServicePrice,
  SHOP_JOSEH_CONFIG,
} from '../src/lib/shopUtils.js';
import { getClientPortrait } from '../src/lib/imageUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function makeRequest(url, options = {}) {
  return new Request(url, {
    method: options.method || 'GET',
    headers: options.headers || {},
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
}

export function registerAuditV2BarberOsTests(runner) {
  runner.describe('Audit V2 — Pure Barbershop, Photo-to-EMR, Theme Propagation & Full-Stack Fixes', () => {
    runner.it('AV2.1: GET /public-state includes themeId (and reflects custom themeId after update_shop_schedule)', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';

      // Default public state
      const req1 = makeRequest(`https://example.test/api/shops/${slug}/public-state?date=2026-12-03`);
      const res1 = await bookingHandler(req1, { params: { shopSlug: slug } });
      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.success).toBe(true);
      expect(data1.shop.themeId).toBe('urban-emerald');
      expect(data1.shop.pin).toBeUndefined();
      expect(data1.shop.services.length).toBe(16);

      // Update themeId via barber PIN sync action
      const patchReq = makeRequest(`https://example.test/api/shops/${slug}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-shop-pin': '2023',
        },
        body: {
          action: 'update_shop_schedule',
          payload: { themeId: 'obsidian-gold' },
        },
      });
      const patchRes = await syncHandler(patchReq, { params: { shopSlug: slug } });
      expect(patchRes.status).toBe(200);

      const req2 = makeRequest(`https://example.test/api/shops/${slug}/public-state?date=2026-12-03`);
      const res2 = await bookingHandler(req2, { params: { shopSlug: slug } });
      const data2 = await res2.json();
      expect(data2.shop.themeId).toBe('obsidian-gold');
    });

    runner.it('AV2.2: POST /booking enforces isWalkInOnly No-Show 403 block on appointments while allowing walk-ins', async () => {
      resetMemoryStore();
      const slug = 'kutz-madrid';
      await setShopClients(slug, [
        {
          id: 'cli-noshow-1',
          name: 'Cliente Plantón',
          phone: '699111222',
          isWalkInOnly: true,
          noShowCount: 2,
          reliabilityScore: 40,
        },
      ]);

      // Appointment booking MUST be blocked (403)
      const aptReq = makeRequest(`https://example.test/api/shops/${slug}/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: {
          type: 'appointment',
          clientName: 'Cliente Plantón',
          clientPhone: '+34 699 111 222',
          date: '2026-12-04',
          timeSlot: '12:00',
          barberId: 'rex',
          serviceId: 'skin-fade',
          serviceName: 'Skin Fade #000',
          durationMinutes: 30,
          rgpdConsent: { acceptedPrivacy: true, policyVersion: '2026-04-v1' },
        },
      });
      const aptRes = await bookingHandler(aptReq, { params: { shopSlug: slug } });
      expect(aptRes.status).toBe(403);
      const aptData = await aptRes.json();
      expect(aptData.error).toBe('walkin_only_client');

      // Walk-in MUST still be allowed (201)
      const walkReq = makeRequest(`https://example.test/api/shops/${slug}/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: {
          type: 'walkin',
          clientName: 'Cliente Plantón',
          clientPhone: '699111222',
          serviceName: 'Skin Fade #000',
          rgpdConsent: { acceptedPrivacy: true, policyVersion: '2026-04-v1' },
        },
      });
      const walkRes = await bookingHandler(walkReq, { params: { shopSlug: slug } });
      expect(walkRes.status).toBe(201);
    });

    runner.it('AV2.3: POST /booking enforces walkInOpen === false 403 block on walk-ins', async () => {
      resetMemoryStore();
      const slug = 'kutz-madrid';
      const baseCfg = await getShopConfig(slug);
      await setShopConfig(slug, { ...baseCfg, walkInOpen: false });

      const walkReq = makeRequest(`https://example.test/api/shops/${slug}/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: {
          type: 'walkin',
          clientName: 'Marcos WalkIn',
          clientPhone: '611222333',
          serviceName: 'Skin Fade #000',
          rgpdConsent: { acceptedPrivacy: true, policyVersion: '2026-04-v1' },
        },
      });
      const walkRes = await bookingHandler(walkReq, { params: { shopSlug: slug } });
      expect(walkRes.status).toBe(403);
      const data = await walkRes.json();
      expect(data.error).toBe('walkin_closed');
    });

    runner.it('AV2.4: QR approve creates client with empty avatar (no stock female photo) and finish marks appointment completed', async () => {
      resetMemoryStore();
      const slug = 'kutz-madrid';

      // Create booking via public endpoint
      const bookReq = makeRequest(`https://example.test/api/shops/${slug}/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: {
          type: 'appointment',
          clientName: 'Diego Nuevo',
          clientPhone: '644555666',
          date: '2026-12-05',
          timeSlot: '11:00',
          barberId: 'rex',
          serviceId: 'skin-fade',
          serviceName: 'Skin Fade #000',
          durationMinutes: 30,
          rgpdConsent: { acceptedPrivacy: true, policyVersion: '2026-04-v1' },
        },
      });
      const bookRes = await bookingHandler(bookReq, { params: { shopSlug: slug } });
      expect(bookRes.status).toBe(201);
      const booked = await bookRes.json();
      const aptId = booked.appointment.id;

      // Approve via barber PIN
      const appReq = makeRequest(`https://example.test/api/shops/${slug}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-shop-pin': '1234' },
        body: { action: 'approve', payload: { appointmentId: aptId } },
      });
      const appRes = await syncHandler(appReq, { params: { shopSlug: slug } });
      expect(appRes.status).toBe(200);

      const clientsAfterApprove = await getShopClients(slug);
      const created = clientsAfterApprove.find((c) => c.name === 'Diego Nuevo');
      expect(created).toBeDefined();
      expect(created.avatar).toBe('');
      expect(String(created.avatar).includes('53994a69daeb')).toBe(false);

      // Finish chair via barber PIN
      const finReq = makeRequest(`https://example.test/api/shops/${slug}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-shop-pin': '1234' },
        body: {
          action: 'finish',
          payload: {
            appointmentId: aptId,
            clientId: created.id,
            serviceName: 'Skin Fade #000',
          },
        },
      });
      const finRes = await syncHandler(finReq, { params: { shopSlug: slug } });
      expect(finRes.status).toBe(200);

      const apts = await getShopAppointments(slug);
      const finishedApt = apts.find((a) => a.id === aptId);
      expect(finishedApt.status).toBe('completed');
    });

    runner.it('AV2.5: mergeSyncedClients prevents 5s polling from overwriting fresh local clients or uploaded photos', () => {
      const now = Date.now();
      const localClients = [
        {
          id: 'cli-local-new',
          name: 'Local Fresh',
          avatar: 'data:image/jpeg;base64,LOCALPHOTO',
          updatedAt: now - 2000,
          treatments: [],
        },
        {
          id: 'cli-shared',
          name: 'Carlos',
          avatar: 'data:image/jpeg;base64,NEWPORTRAIT',
          updatedAt: now - 1000,
          treatments: [{ id: 't-local', name: 'Fade', afterPhoto: 'data:image/jpeg;base64,AFTER' }],
        },
      ];
      const remoteClients = [
        {
          id: 'cli-shared',
          name: 'Carlos',
          avatar: '',
          updatedAt: now - 60000,
          treatments: [],
        },
        {
          id: 'cli-remote-only',
          name: 'Remote Guy',
          avatar: '',
          updatedAt: now - 50000,
          treatments: [],
        },
      ];

      const merged = mergeSyncedClients(remoteClients, localClients, [], now);
      expect(merged.some((c) => c.id === 'cli-local-new')).toBe(true);
      expect(merged.some((c) => c.id === 'cli-remote-only')).toBe(true);
      const shared = merged.find((c) => c.id === 'cli-shared');
      expect(shared.avatar).toBe('data:image/jpeg;base64,NEWPORTRAIT');
      expect(shared.treatments.length).toBe(1);
    });

    runner.it('AV2.6: resolveServicePrice resolves real catalog prices (no hardcoded 22€/28€ fallback)', () => {
      const services = SHOP_JOSEH_CONFIG.services;
      expect(resolveServicePrice('s6', services)).toBe(5);
      expect(resolveServicePrice('Cejas', services)).toBe(5);
      expect(resolveServicePrice('Barba', services)).toBe(15);
      expect(resolveServicePrice('Corte y barba (incluye cejas)', services)).toBe(30);
      expect(resolveServicePrice('s15', services)).toBe(60);
      expect(resolveServicePrice('Servicio custom', services, 42)).toBe(42);
    });

    runner.it('AV2.7: getClientPortrait resolves avatar -> photo -> latest afterPhoto -> beforePhoto -> empty', () => {
      expect(getClientPortrait({ avatar: 'https://a.test/1.jpg', photo: 'https://a.test/2.jpg' })).toBe('https://a.test/1.jpg');
      expect(getClientPortrait({ avatar: '', photo: 'https://a.test/2.jpg' })).toBe('https://a.test/2.jpg');
      expect(
        getClientPortrait({
          avatar: '',
          treatments: [
            { id: 't1', afterPhoto: 'data:image/jpeg;base64,AFTER1', beforePhoto: 'data:image/jpeg;base64,BEFORE1' },
          ],
        })
      ).toBe('data:image/jpeg;base64,AFTER1');
      expect(
        getClientPortrait({
          avatar: '',
          treatments: [{ id: 't1', beforePhoto: 'data:image/jpeg;base64,BEFORE1' }],
        })
      ).toBe('data:image/jpeg;base64,BEFORE1');
      expect(getClientPortrait({ avatar: '', treatments: [] })).toBe('');
    });

    runner.it('AV2.8: Pure barbershop hygiene — clinical dead files and unused firebase dependency are removed', () => {
      expect(fs.existsSync(path.resolve(projectRoot, 'src/components/LuminaMorphModal.jsx'))).toBe(false);
      expect(fs.existsSync(path.resolve(projectRoot, 'src/components/AIAssistantModal.jsx'))).toBe(false);
      expect(fs.existsSync(path.resolve(projectRoot, 'src/lib/firebase.js'))).toBe(false);
      const pkg = JSON.parse(fs.readFileSync(path.resolve(projectRoot, 'package.json'), 'utf8'));
      expect(pkg.dependencies?.firebase).toBeUndefined();
    });
  });
}
