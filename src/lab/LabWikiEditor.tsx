import { useEffect, useRef } from 'react';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { ImageSquare } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { pickAndInsertImage } from '../editor/extensions/imageInsert';
import { markdownSetup } from '../editor/extensions/markdownSetup';
import { useLabStore } from './labStore';
import { TEXT_BUTTON } from './labUi';

interface LabWikiEditorProps {
  vaultRoot: string;
  /** Initial content only: mounts once, like CardTextEditor; changes go out through onChange. */
  value: string;
  onChange?: (value: string) => void;
  onNavigate: (path: string) => void;
  onBlur?: () => void;
  /** The peek popup shows the body read-only: images and formatting render everywhere, no image button. */
  readOnly?: boolean;
}

/** The topic body: the notes editor's live-preview markdown. Images can be pasted, dropped or picked, and render inline. */
export function LabWikiEditor({ vaultRoot, value, onChange, onNavigate, onBlur, readOnly = false }: LabWikiEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onNavigate, onBlur });
  handlers.current = { onChange, onNavigate, onBlur };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: value,
        // Caret at the end, not 0: a leading image's line would otherwise open as raw `![](…)` text.
        selection: { anchor: value.length },
        extensions: [
          ...markdownSetup(vaultRoot, (path) => handlers.current.onNavigate(path), readOnly),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) handlers.current.onChange?.(update.state.doc.toString());
          }),
          EditorView.domEventHandlers({ blur: () => handlers.current.onBlur?.() }),
          EditorView.contentAttributes.of({ 'aria-label': 'Topic notes' }),
          // Prec.highest: markdownSetup's auxinEditorTheme comes first in this list, so it would win otherwise.
          Prec.highest(EditorView.theme({
            '.cm-content': readOnly
              ? // The peek popup is narrow: drop the notes' centered max width (40px gutters a side) and overscroll space.
                { minHeight: '0', padding: '0', paddingBottom: '0', maxWidth: 'none', margin: '0' }
              : { minHeight: '40vh', padding: '0' },
            '&': { height: 'auto' },
            '.cm-scroller': { overflow: 'visible' },
          })),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Mount once per vault; see the value doc comment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultRoot, readOnly]);

  function addImage() {
    const view = viewRef.current;
    if (!view) return;
    pickAndInsertImage(view, vaultRoot).catch((error: unknown) =>
      useLabStore.setState({ error: `Image not added: ${error instanceof Error ? error.message : String(error)}` }),
    );
  }

  // Paste and drop are handled inside markdownSetup; the button covers picking a file from disk.
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div ref={containerRef} className="min-w-0" />
      {!readOnly && (
      <button type="button" onClick={addImage} className={`${TEXT_BUTTON} self-start`}>
        <ImageSquare size={ICON_SIZE.sm} /> add image
      </button>
      )}
    </div>
  );
}
