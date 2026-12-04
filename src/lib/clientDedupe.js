/**
 * Canonical client matching, merge, and phone deduplication utilities.
 * Prevents duplicate client cards across manual creation, QR bookings, and cloud sync.
 */

export function normalizePhoneKey(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

function isGenericClientName(name) {
  const clean = String(name || '').trim().toLowerCase();
  return !clean || clean === 'cliente' || clean === 'cliente habitual' || clean === 'cliente en salón';
}

function mergeTreatments(existingList = [], incomingList = []) {
  const byKey = new Map();
  const push = (t, preferIncoming) => {
    if (!t || typeof t !== 'object') return;
    const key = t.id ? `id:${String(t.id)}` : `sig:${t.date || ''}|${t.name || ''}|${t.formula || ''}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...t });
    } else {
      const merged = preferIncoming ? { ...prev, ...t } : { ...t, ...prev };
      merged.beforePhoto = t.beforePhoto || prev.beforePhoto || '';
      merged.afterPhoto = t.afterPhoto || prev.afterPhoto || '';
      merged.photo = t.photo || prev.photo || '';
      merged.photos = t.photos || prev.photos;
      byKey.set(key, merged);
    }
  };
  (Array.isArray(existingList) ? existingList : []).forEach((t) => push(t, false));
  (Array.isArray(incomingList) ? incomingList : []).forEach((t) => push(t, true));
  return Array.from(byKey.values()).sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
}

function mergeBonos(existingList = [], incomingList = []) {
  const byKey = new Map();
  const push = (b) => {
    if (!b || typeof b !== 'object') return;
    const key = b.id ? `id:${String(b.id)}` : `title:${String(b.title || b.name || '')}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...b });
    } else {
      byKey.set(key, {
        ...prev,
        ...b,
        ...(prev.total !== undefined || b.total !== undefined
          ? { total: Math.max(Number(prev.total || 0), Number(b.total || 0)) }
          : {}),
        ...(prev.used !== undefined || b.used !== undefined
          ? { used: Math.max(Number(prev.used || 0), Number(b.used || 0)) }
          : {}),
        ...(prev.totalSessions !== undefined || b.totalSessions !== undefined
          ? { totalSessions: Math.max(Number(prev.totalSessions || 0), Number(b.totalSessions || 0)) }
          : {}),
        ...(prev.usedSessions !== undefined || b.usedSessions !== undefined
          ? { usedSessions: Math.max(Number(prev.usedSessions || 0), Number(b.usedSessions || 0)) }
          : {}),
      });
    }
  };
  (Array.isArray(existingList) ? existingList : []).forEach(push);
  (Array.isArray(incomingList) ? incomingList : []).forEach(push);
  return Array.from(byKey.values());
}

function mergeConsent(existingConsent, incomingConsent) {
  if (incomingConsent?.revokedAt) return incomingConsent;
  if (existingConsent?.revokedAt && !incomingConsent?.signedAt) return existingConsent;
  if (existingConsent?.signed && !incomingConsent?.signed) return existingConsent;
  return incomingConsent || existingConsent;
}

export function mergeClientRecords(existing, incoming, { isSameId = false } = {}) {
  if (!existing) return incoming;
  if (!incoming) return existing;

  const sameId = isSameId || String(existing.id) === String(incoming.id);
  const now = Date.now();

  if (sameId) {
    return {
      ...existing,
      ...incoming,
      id: String(existing.id),
      name: !isGenericClientName(incoming.name) ? incoming.name : existing.name || incoming.name || '',
      phone: incoming.phone || existing.phone || '',
      avatar: incoming.avatar || existing.avatar || '',
      photo: incoming.photo || existing.photo || '',
      treatments: Array.isArray(incoming.treatments) ? incoming.treatments : existing.treatments || [],
      bonos: Array.isArray(incoming.bonos) ? incoming.bonos : existing.bonos || [],
      consent: mergeConsent(existing.consent, incoming.consent),
      updatedAt: Math.max(Number(existing.updatedAt || 0), Number(incoming.updatedAt || 0), now),
    };
  }

  const existingLast = String(existing.lastVisit || '').trim();
  const incomingLast = String(incoming.lastVisit || '').trim();
  const isWeakLast = (v) => !v || v === 'Alta QR' || v === 'Alta nueva';
  const mergedLastVisit = !isWeakLast(existingLast)
    ? existingLast
    : !isWeakLast(incomingLast)
    ? incomingLast
    : existingLast || incomingLast;

  return {
    ...incoming,
    ...existing,
    id: String(existing.id),
    name: !isGenericClientName(existing.name) ? existing.name : incoming.name || existing.name || '',
    phone: existing.phone || incoming.phone || '',
    email: existing.email || incoming.email || '',
    avatar: existing.avatar || incoming.avatar || '',
    photo: existing.photo || incoming.photo || '',
    indicativeStyle: existing.indicativeStyle || incoming.indicativeStyle || '',
    treatment: existing.treatment || incoming.treatment || '',
    formula: existing.formula || incoming.formula || '',
    notes: existing.notes || incoming.notes || '',
    lastVisit: mergedLastVisit,
    noShowCount: Math.max(Number(existing.noShowCount || 0), Number(incoming.noShowCount || 0)),
    completedVisits: Math.max(Number(existing.completedVisits || 0), Number(incoming.completedVisits || 0)),
    isWalkInOnly: Boolean(existing.isWalkInOnly || incoming.isWalkInOnly),
    reliabilityScore:
      existing.reliabilityScore !== undefined
        ? Number(existing.reliabilityScore)
        : incoming.reliabilityScore !== undefined
        ? Number(incoming.reliabilityScore)
        : 100,
    bonos: mergeBonos(existing.bonos, incoming.bonos),
    treatments: mergeTreatments(existing.treatments, incoming.treatments),
    consent: mergeConsent(existing.consent, incoming.consent),
    updatedAt: Math.max(Number(existing.updatedAt || 0), Number(incoming.updatedAt || 0), now),
  };
}

export function dedupeClientsByPhone(list = []) {
  if (!Array.isArray(list)) return [];
  const result = [];
  const idxById = new Map();
  const idxByPhone = new Map();

  for (const item of list) {
    if (!item || !item.id) continue;
    const idStr = String(item.id);
    const phoneKey = normalizePhoneKey(item.phone);

    let matchIdx = idxById.get(idStr);
    let matchedSameId = matchIdx !== undefined;
    if (matchIdx === undefined && phoneKey) {
      matchIdx = idxByPhone.get(phoneKey);
      matchedSameId = false;
    }

    if (matchIdx !== undefined) {
      const merged = mergeClientRecords(result[matchIdx], item, { isSameId: matchedSameId });
      result[matchIdx] = merged;
      idxById.set(String(merged.id), matchIdx);
      const mergedPhoneKey = normalizePhoneKey(merged.phone);
      if (mergedPhoneKey) idxByPhone.set(mergedPhoneKey, matchIdx);
    } else {
      const nextIdx = result.length;
      result.push(item);
      idxById.set(idStr, nextIdx);
      if (phoneKey) idxByPhone.set(phoneKey, nextIdx);
    }
  }
  return result;
}

export function findClientByIdOrPhone(list = [], targetOrPhone = null) {
  if (!Array.isArray(list) || list.length === 0) return null;
  if (typeof targetOrPhone === 'string') {
    const key = normalizePhoneKey(targetOrPhone);
    return key ? list.find((c) => normalizePhoneKey(c.phone) === key) || null : null;
  }
  if (!targetOrPhone || typeof targetOrPhone !== 'object') return null;
  if (targetOrPhone.id !== undefined && targetOrPhone.id !== null) {
    const byId = list.find((c) => String(c.id) === String(targetOrPhone.id));
    if (byId) return byId;
  }
  const key = normalizePhoneKey(targetOrPhone.phone);
  return key ? list.find((c) => normalizePhoneKey(c.phone) === key) || null : null;
}

export function upsertClientInList(list = [], incomingClient, { prependNew = true } = {}) {
  const cleanList = dedupeClientsByPhone(Array.isArray(list) ? list : []);
  if (!incomingClient || !incomingClient.id) {
    return { list: cleanList, client: incomingClient || null, merged: false };
  }
  const incomingId = String(incomingClient.id);
  const incomingPhoneKey = normalizePhoneKey(incomingClient.phone);

  let idx = cleanList.findIndex((c) => String(c.id) === incomingId);
  let isSameId = idx !== -1;
  if (idx === -1 && incomingPhoneKey) {
    idx = cleanList.findIndex((c) => normalizePhoneKey(c.phone) === incomingPhoneKey);
    isSameId = false;
  }

  if (idx !== -1) {
    const mergedClient = mergeClientRecords(cleanList[idx], incomingClient, { isSameId });
    const nextList = cleanList.map((c, i) => (i === idx ? mergedClient : c));
    const finalList = dedupeClientsByPhone(nextList);
    const canonical = finalList.find((c) => String(c.id) === String(mergedClient.id)) || mergedClient;
    return { list: finalList, client: canonical, merged: true };
  }

  const ordered = prependNew ? [incomingClient, ...cleanList] : [...cleanList, incomingClient];
  const finalList = dedupeClientsByPhone(ordered);
  const canonical = finalList.find((c) => String(c.id) === incomingId) || incomingClient;
  return { list: finalList, client: canonical, merged: false };
}
