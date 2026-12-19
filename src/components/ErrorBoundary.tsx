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

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع في عرض الصفحة.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#05070B] text-[#E8ECF2] flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-[#10141C] border border-white/10 rounded-xl p-6 text-center space-y-4">
            <h1 className="font-literary text-2xl font-bold text-white">
              تعذر تحميل تجربة القراءة
            </h1>
            <p className="text-sm text-[#94A0B4] leading-relaxed">
              واجه التطبيق خطأ مؤقتًا أثناء المعالجة. يمكنك إعادة المحاولة لاستكمال رحلتك داخل كوكب النسيان.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-medium transition-colors cursor-pointer"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
