import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/** Catches unexpected runtime errors in child component trees and renders an accessible recovery UI. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ClearHearth] Uncaught UI error:', error.message, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="mx-auto my-6 max-w-2xl rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-950"
        >
          <h2 className="text-base font-semibold">
            {this.props.fallbackTitle ?? 'This section encountered an unexpected issue'}
          </h2>
          <p className="mt-1 text-sm text-rose-800">
            Your saved household settings are safe. You can reload this section below.
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-4 rounded-lg bg-rose-800 px-4 py-2 text-sm font-medium text-white hover:bg-rose-900 min-h-10 cursor-pointer"
          >
            Reload Section
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
