import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { imageFilesFrom } from '../../canvas/canvasImages';
import { insertImageBlob } from './imageInsert';

/**
 * Pasting or dragging-and-dropping an image into the editor saves it into
 * the vault's attachments folder and inserts a markdown image link at the
 * drop/cursor position, instead of falling through to CodeMirror's default
 * (pasting nothing useful, or dropping as plain text).
 */
export function createImageDropPastePlugin(vaultRoot: string): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const file = imageFilesFrom(event.clipboardData)[0];
      if (!file) return false;
      event.preventDefault();
      void insertImageBlob(view, vaultRoot, file, file.name);
      return true;
    },
    drop(event, view) {
      const file = imageFilesFrom(event.dataTransfer)[0];
      if (!file) return false;
      event.preventDefault();
      void insertImageBlob(view, vaultRoot, file, file.name);
      return true;
    },
  });
}
