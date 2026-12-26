import React, { useState } from 'react';
import { Download, FolderInput, FolderOpen, Save, X } from 'lucide-react';
import { AppSettings, ExportFormat, SpacingMode, ThemeMode, WritingDirection } from '../../shared/types';

interface SettingsModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
  onPickFolder: (title: string) => Promise<string | null>;
  onImportCliLibrary: () => Promise<void>;
  onExportBackup: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onClose,
  onSave,
  onPickFolder,
  onImportCliLibrary,
  onExportBackup,
}) => {
  const [draft, setDraft] = useState<AppSettings>({ ...settings });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <h2>Settings &amp; Library Tools</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Appearance & Storage */}
          <div className="section-card">
            <div className="section-card-title">Appearance &amp; Library Storage</div>

            <div className="grid-2">
              <div className="field">
                <label>Theme</label>
                <select
                  className="select-compact"
                  value={draft.theme}
                  onChange={(e) => setDraft({ ...draft, theme: e.target.value as ThemeMode })}
                >
                  <option value="system">System Automatic</option>
                  <option value="light">Washi Paper (Light)</option>
                  <option value="dark">Sumi Ink (Dark)</option>
                </select>
              </div>

              <div className="field">
                <label>Syosetu Request Delay (ms)</label>
                <input
                  type="number"
                  min={150}
                  max={5000}
                  step={50}
                  className="input"
                  value={draft.requestDelayMs}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      requestDelayMs: Math.max(150, parseInt(e.target.value, 10) || 450),
                    })
                  }
                />
              </div>
            </div>

            <div className="field">
              <label>Library Data Folder (cache, covers, built EPUB/KEPUB)</label>
              <div className="row-gap">
                <input
                  type="text"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  value={draft.libraryDir}
                  onChange={(e) => setDraft({ ...draft, libraryDir: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const folder = await onPickFolder('Choose Library Storage Folder');
                    if (folder) setDraft({ ...draft, libraryDir: folder });
                  }}
                >
                  <FolderOpen size={14} />
                  Browse
                </button>
              </div>
            </div>
          </div>

          {/* Default Ebook Formatting */}
          <div className="section-card">
            <div className="section-card-title">Default EPUB / KEPUB Formatting</div>
            <div className="grid-2">
              <div className="field">
                <label>Default Output Format</label>
                <select
                  className="select-compact"
                  value={draft.defaultExportFormat}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultExportFormat: e.target.value as ExportFormat })
                  }
                >
                  <option value="kepub">KEPUB (.kepub.epub) — Recommended for Kobo</option>
                  <option value="epub">Standard EPUB3 (.epub)</option>
                </select>
              </div>

              <div className="field">
                <label>Default Writing Direction</label>
                <select
                  className="select-compact"
                  value={draft.defaultWritingDirection}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      defaultWritingDirection: e.target.value as WritingDirection,
                    })
                  }
                >
                  <option value="vertical">Vertical (縦書き, RTL)</option>
                  <option value="horizontal">Horizontal (横書き, LTR)</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Default Spacing Mode</label>
              <select
                className="select-compact"
                value={draft.defaultSpacingMode}
                onChange={(e) =>
                  setDraft({ ...draft, defaultSpacingMode: e.target.value as SpacingMode })
                }
              >
                <option value="smart">Smart — Collapse 2+ consecutive blank lines</option>
                <option value="compact">Compact — Remove all spacer breaks (-c)</option>
                <option value="original">Original — Keep exact Syosetu line breaks</option>
              </select>
            </div>

            <label className="toggle-row">
              <span>Auto Tate-chu-yoko (縦中横) for 2-digit numbers &amp; !?</span>
              <input
                type="checkbox"
                checked={draft.defaultAutoTateChuYoko}
                onChange={(e) => setDraft({ ...draft, defaultAutoTateChuYoko: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>Include Author Preface (前書き)</span>
              <input
                type="checkbox"
                checked={draft.defaultIncludePreface}
                onChange={(e) => setDraft({ ...draft, defaultIncludePreface: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>Include Author Afterword (後書き)</span>
              <input
                type="checkbox"
                checked={draft.defaultIncludeAfterword}
                onChange={(e) => setDraft({ ...draft, defaultIncludeAfterword: e.target.checked })}
              />
            </label>
          </div>

          {/* Kobo Integration Settings */}
          <div className="section-card">
            <div className="section-card-title">Kobo USB Sync Preferences</div>

            <div className="field">
              <label>Kobo Destination Subfolder Template</label>
              <input
                type="text"
                className="input mono"
                style={{ fontSize: 12.5 }}
                placeholder="Syosetu/{author}"
                value={draft.koboSubfolderTemplate}
                onChange={(e) => setDraft({ ...draft, koboSubfolderTemplate: e.target.value })}
              />
              <span className="muted" style={{ fontSize: 11.5 }}>
                Tokens: <code>{'{author}'}</code>, <code>{'{title}'}</code>, <code>{'{code}'}</code>,{' '}
                <code>{'{shelf}'}</code>
              </span>
            </div>

            <div className="field">
              <label>Custom Kobo Mount Folder (Optional)</label>
              <div className="row-gap">
                <input
                  type="text"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  placeholder="Leave blank for automatic macOS / Windows USB detection"
                  value={draft.koboCustomMountPath}
                  onChange={(e) => setDraft({ ...draft, koboCustomMountPath: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const folder = await onPickFolder('Select Kobo Mount Folder');
                    if (folder) setDraft({ ...draft, koboCustomMountPath: folder });
                  }}
                >
                  <FolderOpen size={14} />
                  Browse
                </button>
              </div>
            </div>

            <label className="toggle-row">
              <span>
                Prefer KEPUB (.kepub.epub) when sending to Kobo
                <small>Enables native Kobo stats, faster page turns, and crisp Japanese vertical rendering</small>
              </span>
              <input
                type="checkbox"
                checked={draft.koboPreferKepub}
                onChange={(e) => setDraft({ ...draft, koboPreferKepub: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>
                Auto-sync reading progress when Kobo connects
                <small>Reads KoboReader.sqlite read-only to update chapter &amp; % progress</small>
              </span>
              <input
                type="checkbox"
                checked={draft.autoSyncKoboProgressOnConnect}
                onChange={(e) =>
                  setDraft({ ...draft, autoSyncKoboProgressOnConnect: e.target.checked })
                }
              />
            </label>
          </div>

          {/* Migration & Backup */}
          <div className="section-card">
            <div className="section-card-title">Migration &amp; Backup</div>
            <div className="row-gap" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={onImportCliLibrary}>
                <FolderInput size={14} />
                Import Legacy CLI Library (novels.json + cache)
              </button>
              <button type="button" className="btn btn-sm" onClick={onExportBackup}>
                <Download size={14} />
                Export Library Backup JSON
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
            <Save size={14} />
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
};
