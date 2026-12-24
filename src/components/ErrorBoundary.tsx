import React from 'react';

/* Without a boundary, one throw in render or in an effect unmounts the whole React tree: a
   black window. Around <App/> it shows a screen with two ways out; around one area (`area`)
   the rest of the app stays alive and "Restart" remounts only that area. Neither ever
   touches the user's presets, projects, settings or key: "Reset layout" removes only the
   panel sizes. */

const LAYOUT_PREFIX = 'react-resizable-panels:';
const AREA_TEXT = {
  lab: 'The Lab stopped because of an error.',
  gemini: 'The Gemini panel stopped because of an error.',
};

function resetLayout() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(LAYOUT_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch { /* storage blocked: reloading is all that is left */ }
  window.location.reload();
}

const buttonStyle: React.CSSProperties = {
  border: '1px solid var(--syn-violet)',
  borderRadius: 8,
  padding: '8px 18px',
  color: 'var(--syn-text)',
  fontFamily: 'var(--syn-font-mono)',
  fontSize: 11,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  cursor: 'pointer',
};

interface Props {
  area?: keyof typeof AREA_TEXT;
  /** called just before the area is remounted */
  onRestart?: () => void;
  children?: React.ReactNode;
}
interface State { failed: boolean; run: number }

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false, run: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`${this.props.area ?? 'app'} stopped`, error);
  }

  restart = () => {
    this.props.onRestart?.();
    this.setState((s) => ({ failed: false, run: s.run + 1 }));
  };

  render() {
    const { area, children } = this.props;
    if (!this.state.failed) return <React.Fragment key={this.state.run}>{children}</React.Fragment>;
    return (
      <div
        role="alert"
        data-testid={area ? `error-area-${area}` : 'error-screen'}
        style={{
          width: '100%',
          height: area ? '100%' : '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          padding: 24,
          textAlign: 'center',
          background: 'var(--syn-ink-900)',
          color: 'var(--syn-text)',
          fontFamily: 'var(--syn-font-sans)',
          fontSize: 14,
        }}
      >
        <p>{area ? AREA_TEXT[area] : 'Something went wrong and VFX SYNTECH had to stop.'}</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
          {area ? (
            <button type="button" data-testid="error-restart" style={buttonStyle} onClick={this.restart}>Restart</button>
          ) : (
            <>
              <button type="button" data-testid="error-reload" style={buttonStyle} onClick={() => window.location.reload()}>Reload</button>
              <button type="button" data-testid="error-reset-layout" style={buttonStyle} onClick={resetLayout}>Reset layout</button>
            </>
          )}
        </div>
      </div>
    );
  }
}
