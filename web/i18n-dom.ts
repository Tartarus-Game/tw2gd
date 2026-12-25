import {staticTranslations} from './i18n.ts';
import type {Language} from './i18n.ts';

/** Capture only static interface text before creating controls or loading projects.
 * Retain text nodes and all input elements so switching language never loses state.
 */
export function bindStaticTranslations(root: HTMLElement): (language: Language) => void {
  const bindings: ((language: Language) => void)[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const original = text.data;
    const en = original.trim();
    const zh = staticTranslations[en];
    if (!zh) continue;
    bindings.push(language => {
      text.data = language === 'zh-CN' ? original.replace(en, zh) : original;
    });
  }
  for (const node of root.querySelectorAll<HTMLElement>('[aria-label], meta[name="description"]')) {
    for (const attribute of ['aria-label', 'content']) {
      const en = node.getAttribute(attribute);
      if (!en) continue;
      const zh = staticTranslations[en];
      if (zh) bindings.push(language => node.setAttribute(attribute, language === 'zh-CN' ? zh : en));
    }
  }
  return language => {
    root.lang = language;
    for (const binding of bindings) binding(language);
  };
}
