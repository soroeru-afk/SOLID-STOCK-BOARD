import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg =
      error instanceof Error
        ? error.message || error.name
        : typeof error === 'string'
        ? error
        : 'Unexpected runtime error';
    return {
      hasError: true,
      errorMessage: msg,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[SOLID STOCK BOARD] Uncaught UI Error:', error, info);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0B0D10] p-6 text-[#E4E7EC]">
        <div className="w-full max-w-md border border-[#2F3744] bg-[#12161C] p-6">
          <div className="mb-4 flex items-center gap-2.5 border-b border-[#252C37] pb-3">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-bold tracking-[0.16em] text-[#9BA3AF]">
                SOLID STOCK BOARD // RECOVERY
              </p>
              <h1 className="mt-0.5 text-sm font-bold text-[#E4E7EC]">
                画面の描画中にエラーが発生しました
              </h1>
            </div>
          </div>

          <p className="mb-3 text-xs leading-relaxed text-[#9BA3AF]">
            予期しないエラーを検出したため、安全のため保護画面を表示しています。再読み込みで復旧できます。
          </p>

          {this.state.errorMessage && (
            <div className="mb-5 border border-[#252C37] bg-[#0B0D10] px-3 py-2 font-mono text-[11px] text-[#D1D5DB] break-words">
              {this.state.errorMessage}
            </div>
          )}

          <button
            type="button"
            onClick={this.handleReload}
            className="flex w-full items-center justify-center gap-2 border border-[#E4E7EC] bg-[#E4E7EC] px-4 py-2 font-mono text-xs font-bold tracking-wider text-[#0B0D10] transition-colors hover:bg-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>RELOAD</span>
          </button>
        </div>
      </div>
    );
  }
}
