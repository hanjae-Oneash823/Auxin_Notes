import { Decoration, EditorView, WidgetType } from '@codemirror/view';

/** CSS variable (set on the scroller by Editor.tsx) holding the title block's height. */
export const TITLE_SPACER_HEIGHT_VAR = '--title-spacer-height';

class TitleSpacerWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');
    spacer.style.height = `var(${TITLE_SPACER_HEIGHT_VAR}, 0px)`;
    return spacer;
  }
}

/** Reserves room at the top of the document for the title overlay (Editor.tsx). A block widget
 *  rather than a margin on .cm-content, so CodeMirror's height map includes it — otherwise its
 *  scroll anchor sits a title-height below the real viewport top, and Enter typed above that
 *  anchor makes it scroll the page down by a line to "keep" the anchor in place. */
export const titleSpacer = EditorView.decorations.of(
  Decoration.set([Decoration.widget({ widget: new TitleSpacerWidget(), block: true, side: -1 }).range(0)]),
);
