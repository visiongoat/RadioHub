// AdSense renders its European consent link in a separate open shadow root.
// Keep Google's button, disclosure and event handlers in their original place.
const control = '.ipr-container > button.ipr-button + .ipr-info';
const theme = `
  @media not (forced-colors: active) {
    :host > .ipr-container {
      margin: 0 !important;
      border: 0 !important;
      padding: 0 16px 16px !important;
      box-sizing: border-box;
      background: #000 !important;
      color: #fff !important;
    }
    :host > .ipr-container > button.ipr-button {
      min-height: 32px;
      max-width: 100%;
      padding-inline: 8px;
      border-radius: 6px;
      overflow-wrap: anywhere;
      color: #f5f5f5 !important;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    :host > .ipr-container > button.ipr-button:is(:hover, :focus-visible) {
      color: #ff65ac !important;
    }
    :host > .ipr-container > button.ipr-button:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: -2px;
    }
    :host > .ipr-container > .ipr-info {
      color: #bcbcc2 !important;
      text-align: center;
      line-height: 18px;
    }
    @media (min-width: 768px) {
      :host > .ipr-container > .ipr-info {
        display: inline-block;
        margin-inline-start: 8px;
      }
    }
    @media (max-width: 767px) {
      :host > .ipr-container > button.ipr-button { min-height: 44px; }
    }
  }
`;

export function themeGooglePrivacyFooter() {
  const styles = new Map<ShadowRoot, HTMLStyleElement>();
  const observer = new MutationObserver(sync);

  function sync() {
    observer.disconnect();
    observer.observe(document.body, { childList: true });
    for (const [root, style] of styles) {
      if (root.host.parentElement !== document.body || !style.isConnected || !root.querySelector(control)) {
        style.remove();
        styles.delete(root);
      }
    }
    for (const host of document.body.children) {
      const root = host.shadowRoot;
      if (!root) continue;
      // The host can arrive before the control, or be replaced after a consent change.
      const box = root.querySelector(control)?.parentElement;
      if (box?.parentNode === root && !styles.has(root)) {
        const style = document.createElement('style');
        style.textContent = theme;
        root.append(style);
        styles.set(root, style);
      }
      observer.observe(root, { childList: true });
    }
  }

  sync();
  return () => {
    observer.disconnect();
    styles.forEach(style => style.remove());
  };
}
