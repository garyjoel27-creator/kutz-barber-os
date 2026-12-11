import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Se produjo un error inesperado en la interfaz.',
    };
  }

  componentDidCatch(error) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[ErrorBoundary]', error);
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#0A0C0F] text-[#F3F4F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#141820] border border-[#252A36] p-6 text-center space-y-4">
            <h1 className="text-xl font-serif font-bold text-white">Algo no cargó como esperábamos</h1>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-3 px-4 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-sm font-bold cursor-pointer"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
