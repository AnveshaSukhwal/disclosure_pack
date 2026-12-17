import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message:
        (error && error.message) ||
        'An unexpected display error occurred in Disclosure Pack.',
    };
  }

  handleReset() {
    this.setState({ hasError: false, message: '' });
    if (typeof this.props.onReset === 'function') {
      this.props.onReset();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="dp-shell">
          <main id="main-content" tabIndex={-1}>
            <div className="dp-state-box dp-state-box--error" role="alert">
              <h2>Something went wrong</h2>
              <p>{this.state.message}</p>
              <button
                type="button"
                className="dp-btn-primary"
                onClick={this.handleReset}
              >
                Retry
              </button>
            </div>
            <p className="dp-mt-md">
              <small>Readiness tooling, not legal advice.</small>
            </p>
          </main>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
