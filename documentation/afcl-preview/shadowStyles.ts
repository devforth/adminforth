import tailwindCss from './preview.css?inline';

// the CSS of the examples is parsed once for the whole docs page and shared by the shadow roots of all examples

// an example does not inherit the font, color and size of the docs text around it
const HOST_CSS = ':host { all: initial; display: block; border-radius: inherit; }';

const PROPERTY_RULE_RE = /@property\s+--[\w-]+\s*\{[^}]*\}/g;

const tailwindSheet = new CSSStyleSheet();
tailwindSheet.replaceSync(HOST_CSS + tailwindCss);

// a shadow root ignores @property, so without them on the page borders, shadows and rings of Tailwind have no --tw-* defaults
const propertySheet = new CSSStyleSheet();
propertySheet.replaceSync(tailwindCss.match(PROPERTY_RULE_RE)!.join('\n'));
document.adoptedStyleSheets.push(propertySheet);

export function addShadowRoot(root: ShadowRoot) {
  root.adoptedStyleSheets = [tailwindSheet];
}
