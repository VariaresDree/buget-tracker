import { Component, type ReactNode } from 'react';

/** Shows a way out when something inside crashes, instead of a blank page. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty-state" role="alert">
        <h3>This part of the app ran into a problem</h3>
        <p>What you saved is still on this device. Reloading locks the app.</p>
        <button className="btn-primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
