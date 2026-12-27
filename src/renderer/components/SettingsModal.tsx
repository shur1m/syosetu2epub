import React, { useState } from 'react';
import { Download, FolderInput, FolderOpen, Save, Upload, X } from 'lucide-react';
import {
  AppLanguage,
  AppSettings,
  ExportFormat,
  SpacingMode,
  ThemeMode,
  WritingDirection,
} from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { APP_THEMES } from '../utils/themes';

interface SettingsModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
  onPickFolder: (title: string) => Promise<string | null>;
  onImportCliLibrary: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: () => Promise<void>;
  onOpenBookmeter?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onClose,
  onSave,
  onPickFolder,
  onImportCliLibrary,
  onExportBackup,
  onImportBackup,
  onOpenBookmeter,
}) => {
  const { t } = useI18n();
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
          <h2>{t('settings.title')}</h2>
          <button type="button" className="icon-btn" aria-label={t('drawer.cancel')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="section-card">
            <div className="section-card-title">{t('settings.appearanceSection')}</div>

            <div className="grid-2">
              <div className="field">
                <label>{t('settings.languageLabel')}</label>
                <select
                  id="settings-language-select"
                  className="select-compact"
                  value={draft.language}
                  onChange={(e) => setDraft({ ...draft, language: e.target.value as AppLanguage })}
                >
                  <option value="en">English</option>
                  <option value="ja">日本語</option>
                </select>
              </div>

              <div className="field">
                <label>{t('settings.delayLabel')}</label>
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
              <label>{t('settings.themeLabel')}</label>
              <div className="theme-picker-grid">
                {APP_THEMES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`theme-swatch-card ${draft.theme === opt.id ? 'active' : ''}`}
                    onClick={() => setDraft({ ...draft, theme: opt.id as ThemeMode })}
                  >
                    <div className="theme-bar-strip">
                      {opt.swatches.map((hex, idx) => (
                        <span key={idx} style={{ background: hex }} />
                      ))}
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{t(opt.labelKey)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>{t('settings.libraryDirLabel')}</label>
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
                    const folder = await onPickFolder(t('settings.libraryDirLabel'));
                    if (folder) setDraft({ ...draft, libraryDir: folder });
                  }}
                >
                  <FolderOpen size={14} />
                  {t('settings.browse')}
                </button>
              </div>
            </div>
          </div>

          <div className="section-card">
            <div className="section-card-title">{t('settings.epubSection')}</div>
            <div className="grid-2">
              <div className="field">
                <label>{t('settings.defaultFormat')}</label>
                <select
                  className="select-compact"
                  value={draft.defaultExportFormat}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultExportFormat: e.target.value as ExportFormat })
                  }
                >
                  <option value="kepub">{t('drawer.formatKepub')}</option>
                  <option value="epub">{t('drawer.formatEpub')}</option>
                </select>
              </div>

              <div className="field">
                <label>{t('settings.defaultDirection')}</label>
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
                  <option value="vertical">{t('drawer.directionVertical')}</option>
                  <option value="horizontal">{t('drawer.directionHorizontal')}</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>{t('settings.defaultSpacing')}</label>
              <select
                className="select-compact"
                value={draft.defaultSpacingMode}
                onChange={(e) =>
                  setDraft({ ...draft, defaultSpacingMode: e.target.value as SpacingMode })
                }
              >
                <option value="smart">{t('drawer.spacingSmart')}</option>
                <option value="compact">{t('drawer.spacingCompact')}</option>
                <option value="original">{t('drawer.spacingOriginal')}</option>
              </select>
            </div>

            <label className="toggle-row">
              <span>{t('drawer.tcyTitle')}</span>
              <input
                type="checkbox"
                checked={draft.defaultAutoTateChuYoko}
                onChange={(e) => setDraft({ ...draft, defaultAutoTateChuYoko: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>{t('drawer.prefaceTitle')}</span>
              <input
                type="checkbox"
                checked={draft.defaultIncludePreface}
                onChange={(e) => setDraft({ ...draft, defaultIncludePreface: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>{t('drawer.afterwordTitle')}</span>
              <input
                type="checkbox"
                checked={draft.defaultIncludeAfterword}
                onChange={(e) => setDraft({ ...draft, defaultIncludeAfterword: e.target.checked })}
              />
            </label>
          </div>

          <div className="section-card">
            <div className="section-card-title">{t('settings.koboSection')}</div>

            <div className="field">
              <label>{t('settings.koboTemplate')}</label>
              <input
                type="text"
                className="input mono"
                style={{ fontSize: 12.5 }}
                placeholder="Syosetu/{author}"
                value={draft.koboSubfolderTemplate}
                onChange={(e) => setDraft({ ...draft, koboSubfolderTemplate: e.target.value })}
              />
              <span className="muted" style={{ fontSize: 11.5 }}>
                {t('settings.koboTokens')}
              </span>
            </div>

            <div className="field">
              <label>{t('settings.koboCustomMount')}</label>
              <div className="row-gap">
                <input
                  type="text"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  placeholder={t('settings.koboCustomMountPlaceholder')}
                  value={draft.koboCustomMountPath}
                  onChange={(e) => setDraft({ ...draft, koboCustomMountPath: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const folder = await onPickFolder(t('settings.koboCustomMount'));
                    if (folder) setDraft({ ...draft, koboCustomMountPath: folder });
                  }}
                >
                  <FolderOpen size={14} />
                  {t('settings.browse')}
                </button>
              </div>
            </div>

            <label className="toggle-row">
              <span>
                {t('settings.koboPreferKepub')}
                <small>{t('settings.koboPreferKepubSub')}</small>
              </span>
              <input
                type="checkbox"
                checked={draft.koboPreferKepub}
                onChange={(e) => setDraft({ ...draft, koboPreferKepub: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>
                {t('settings.koboAutoSync')}
                <small>{t('settings.koboAutoSyncSub')}</small>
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

          <div className="section-card">
            <div className="section-card-title">{t('settings.bookmeterSection')}</div>
            <div className="field">
              <label>{t('bm.userIdLabel')}</label>
              <input
                type="text"
                className="input mono"
                style={{ fontSize: 12.5 }}
                placeholder={t('bm.userIdPlaceholder')}
                value={draft.bookmeterUserId || ''}
                onChange={(e) => setDraft({ ...draft, bookmeterUserId: e.target.value })}
              />
              <span className="muted" style={{ fontSize: 11.5 }}>
                {t('bm.userIdHint')}
              </span>
            </div>

            <label className="toggle-row">
              <span>
                {t('bm.autoSyncTitle')}
                <small>{t('bm.autoSyncSub')}</small>
              </span>
              <input
                type="checkbox"
                checked={draft.bookmeterAutoSync}
                onChange={(e) => setDraft({ ...draft, bookmeterAutoSync: e.target.checked })}
              />
            </label>

            {onOpenBookmeter && (
              <div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    onClose();
                    onOpenBookmeter();
                  }}
                >
                  {t('settings.bookmeterOpenManager')}
                </button>
              </div>
            )}
          </div>

          <div className="section-card">
            <div className="section-card-title">{t('settings.migrationSection')}</div>
            <div className="row-gap" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={onExportBackup}>
                <Download size={14} />
                {t('settings.exportBackup')}
              </button>
              <button type="button" className="btn btn-sm" onClick={onImportBackup}>
                <Upload size={14} />
                {t('settings.importBackup')}
              </button>
              <button type="button" className="btn btn-sm" onClick={onImportCliLibrary}>
                <FolderInput size={14} />
                {t('settings.importCli')}
              </button>
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>
              {t('settings.backupHint')}
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            {t('drawer.cancel')}
          </button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
            <Save size={14} />
            {t('settings.saveSettings')}
          </button>
        </div>
      </div>
    </div>
  );
};
