/**
 * CSS utility functions for overlay styling and isolation
 */

/**
 * Default CSS styles for overlay containers
 */
export const DEFAULT_OVERLAY_STYLES = {
  container: `
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1000;
    overflow: hidden;
  `,
  
  layer: `
    position: absolute;
    pointer-events: auto;
    transform-origin: top left;
  `,
  
  nonInteractive: `
    pointer-events: none;
  `,
  
  hidden: `
    display: none;
  `,
  
  visible: `
    display: block;
  `
};

/**
 * CSS class names for overlay system
 */
export const OVERLAY_CSS_CLASSES = {
  container: 'overlay-html-container',
  layer: 'overlay-layer',
  interactive: 'overlay-interactive',
  nonInteractive: 'overlay-non-interactive',
  screenSpace: 'overlay-screen-space',
  worldSpace: 'overlay-world-space',
  hidden: 'overlay-hidden',
  visible: 'overlay-visible'
};

/**
 * Generate CSS isolation styles to prevent conflicts with main UI
 * @param layerId - Unique layer identifier
 * @returns CSS string for isolation
 */
export const generateIsolationCSS = (layerId: string): string => {
  return `
    .overlay-layer-${layerId} {
      /* Reset common CSS properties to prevent inheritance */
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      border: none;
      background: transparent;
      font-family: inherit;
      font-size: inherit;
      line-height: inherit;
      color: inherit;
      
      /* Ensure proper layering */
      isolation: isolate;
      
      /* Prevent text selection conflicts */
      user-select: auto;
      -webkit-user-select: auto;
      -moz-user-select: auto;
      -ms-user-select: auto;
    }
    
    .overlay-layer-${layerId} * {
      /* Prevent box-sizing conflicts */
      box-sizing: border-box;
    }
  `;
};

/**
 * Create stylesheet element for overlay-specific CSS
 * @param css - CSS content
 * @param id - Stylesheet element ID
 * @returns Style element
 */
export const createStyleSheet = (css: string, id: string): HTMLStyleElement => {
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  return style;
};

/**
 * Inject overlay system styles into document head
 */
export const injectOverlayStyles = (): void => {
  const styleId = 'overlay-system-styles';
  
  // Check if styles already exist
  if (document.getElementById(styleId)) {
    return;
  }
  
  const css = `
    /* Overlay container styles */
    .${OVERLAY_CSS_CLASSES.container} {
      ${DEFAULT_OVERLAY_STYLES.container}
    }
    
    /* Base layer styles */
    .${OVERLAY_CSS_CLASSES.layer} {
      ${DEFAULT_OVERLAY_STYLES.layer}
    }
    
    /* Interactive state */
    .${OVERLAY_CSS_CLASSES.interactive} {
      pointer-events: auto;
    }
    
    /* Non-interactive state */
    .${OVERLAY_CSS_CLASSES.nonInteractive} {
      ${DEFAULT_OVERLAY_STYLES.nonInteractive}
    }
    
    /* Visibility states */
    .${OVERLAY_CSS_CLASSES.hidden} {
      ${DEFAULT_OVERLAY_STYLES.hidden}
    }
    
    .${OVERLAY_CSS_CLASSES.visible} {
      ${DEFAULT_OVERLAY_STYLES.visible}
    }
    
    /* Positioning types */
    .${OVERLAY_CSS_CLASSES.screenSpace} {
      position: absolute;
    }
    
    .${OVERLAY_CSS_CLASSES.worldSpace} {
      position: absolute;
    }
    
    /* Common overlay component styles */
    .overlay-tooltip {
      background: rgba(0, 0, 0, 0.8);
      color: white;
      padding: 8px 12px;
      border-radius: 4px;
      font-size: 12px;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      backdrop-filter: blur(4px);
      z-index: 1100;
    }
    
    .overlay-panel {
      background: white;
      border-radius: 8px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
      padding: 16px;
      max-width: 300px;
      z-index: 1050;
    }
    
    .overlay-badge {
      background: #007bff;
      color: white;
      padding: 4px 8px;
      border-radius: 12px;
      font-size: 11px;
      font-weight: 600;
      z-index: 1080;
    }
    
    /* Animation classes */
    .overlay-fade-in {
      animation: overlayFadeIn 0.2s ease-out;
    }
    
    .overlay-fade-out {
      animation: overlayFadeOut 0.2s ease-in;
    }
    
    .overlay-slide-in {
      animation: overlaySlideIn 0.3s ease-out;
    }
    
    @keyframes overlayFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    
    @keyframes overlayFadeOut {
      from { opacity: 1; }
      to { opacity: 0; }
    }
    
    @keyframes overlaySlideIn {
      from { 
        opacity: 0;
        transform: translateY(-10px);
      }
      to { 
        opacity: 1;
        transform: translateY(0);
      }
    }
  `;
  
  const style = createStyleSheet(css, styleId);
  document.head.appendChild(style);
};

/**
 * Remove overlay system styles from document
 */
export const removeOverlayStyles = (): void => {
  const style = document.getElementById('overlay-system-styles');
  if (style) {
    style.remove();
  }
};

/**
 * Generate responsive positioning CSS for different screen sizes
 * @param breakpoints - Object with breakpoint definitions
 * @returns CSS media queries for responsive positioning
 */
export const generateResponsiveCSS = (breakpoints: {
  mobile?: number;
  tablet?: number;
  desktop?: number;
}): string => {
  const { mobile = 768, tablet = 1024, desktop = 1200 } = breakpoints;
  
  return `
    /* Mobile styles */
    @media (max-width: ${mobile - 1}px) {
      .overlay-tooltip {
        font-size: 14px;
        padding: 10px 14px;
      }
      
      .overlay-panel {
        max-width: calc(100vw - 32px);
        margin: 16px;
      }
    }
    
    /* Tablet styles */
    @media (min-width: ${mobile}px) and (max-width: ${tablet - 1}px) {
      .overlay-panel {
        max-width: 350px;
      }
    }
    
    /* Desktop styles */
    @media (min-width: ${desktop}px) {
      .overlay-panel {
        max-width: 400px;
      }
    }
  `;
};

/**
 * Utility to safely set CSS custom properties
 * @param element - Target element
 * @param properties - Object with CSS custom property names and values
 */
export const setCSSCustomProperties = (
  element: HTMLElement,
  properties: Record<string, string | number>
): void => {
  Object.entries(properties).forEach(([property, value]) => {
    const cssProperty = property.startsWith('--') ? property : `--${property}`;
    element.style.setProperty(cssProperty, String(value));
  });
};

/**
 * Create CSS transform string from position and optional transforms
 * @param position - Base position
 * @param transforms - Additional transforms (scale, rotate, etc.)
 * @returns CSS transform string
 */
export const createTransformString = (
  position: { x: number; y: number },
  transforms?: {
    scale?: number;
    rotate?: number;
    skew?: { x: number; y: number };
  }
): string => {
  const parts = [`translate(${position.x}px, ${position.y}px)`];
  
  if (transforms?.scale !== undefined) {
    parts.push(`scale(${transforms.scale})`);
  }
  
  if (transforms?.rotate !== undefined) {
    parts.push(`rotate(${transforms.rotate}deg)`);
  }
  
  if (transforms?.skew) {
    parts.push(`skew(${transforms.skew.x}deg, ${transforms.skew.y}deg)`);
  }
  
  return parts.join(' ');
};