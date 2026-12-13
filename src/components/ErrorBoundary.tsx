import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error || 'حدث خطأ غير متوقع');
    return { hasError: true, message: raw };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('App ErrorBoundary caught:', error, info);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let parsedText = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as { error?: string; path?: string };
      if (parsed?.error) {
        parsedText = parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // Plain error message
    }

    return (
      <div
        className="fixed inset-0 z-[100] grid place-items-center bg-[#060e18] p-6 text-center"
        dir="rtl"
      >
        <div className="max-w-md w-full rounded-3xl border border-rose-500/40 bg-[#0b1726] p-6 space-y-4 shadow-2xl">
          <h2 className="text-lg font-black text-rose-300">حدث خطأ في الاتصال أو العرض</h2>
          <p className="text-xs text-slate-300 leading-relaxed break-words">
            {parsedText || 'تعذر إتمام العملية الحالية.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full py-2.5 rounded-xl bg-[#0ea5e9] hover:bg-[#38bdf8] text-white font-bold text-xs cursor-pointer"
          >
            إعادة تحميل اللعبة
          </button>
        </div>
      </div>
    );
  }
}
