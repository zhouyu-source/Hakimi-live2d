import React from 'react';
import {
  Camera,
  Command,
  Grid3X3,
  HelpCircle,
  Layers,
  MousePointer2,
  Moon,
  Music,
  PictureInPicture2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Video,
} from 'lucide-react';
import type { CharacterId, RenderOptions, TrackingMode } from '../types/live2d';
import { getCharacterPack, resolvePackCopy } from '../characters/registry';
import { useI18n } from '../i18n/translations';
import { LanguageSwitcher } from './LanguageSwitcher';
import {
  BrandLinkWithGuide,
  BilibiliLogoIcon,
  BILIBILI_URL,
  GitHubLogoIcon,
  GITHUB_REPO_URL,
  XLogoIcon,
  X_POST_URL,
} from './BrandLinkWithGuide';
import { CharacterSwitcher } from './CharacterSwitcher';
import { useStudioExtras } from './studioI18nExtras';

interface TopToolbarProps {
  activeCharacterId: CharacterId;
  onSelectCharacter: (id: CharacterId) => void;
  characterLoading?: boolean;
  trackingMode: TrackingMode;
  onChangeMode: (mode: TrackingMode) => void;
  showMeshWireframe: boolean;
  backgroundStyle: RenderOptions['backgroundStyle'];
  onChangeRenderOptions: (patch: Partial<RenderOptions>) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSnapshot: () => void;
  faceDetected: boolean;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  petBridgeAvailable?: boolean;
  petOpen?: boolean;
  petBusy?: boolean;
  onTogglePet?: () => void;
}

const MODE_ITEMS: Array<{ id: TrackingMode; icon: React.ReactNode }> = [
  { id: 'cursor', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
  { id: 'sway', icon: <Music className="w-3.5 h-3.5" /> },
  { id: 'demo', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'webcam', icon: <Video className="w-3.5 h-3.5" /> },
  { id: 'manual', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
];

const BG_CYCLE: Array<RenderOptions['backgroundStyle']> = ['studio', 'dark', 'transparent', 'chroma'];

export const TopToolbar: React.FC<TopToolbarProps> = React.memo(
  ({
    activeCharacterId,
    onSelectCharacter,
    characterLoading = false,
    trackingMode,
    onChangeMode,
    showMeshWireframe,
    backgroundStyle,
    onChangeRenderOptions,
    theme,
    onToggleTheme,
    onSnapshot,
    faceDetected,
    onOpenCommandPalette,
    onOpenShortcuts,
    petBridgeAvailable = false,
    petOpen = false,
    petBusy = false,
    onTogglePet,
  }) => {
    const { locale, t, getBgLabel, getModeLabel } = useI18n();
    const extras = useStudioExtras(locale);
    const currentBgIdx = BG_CYCLE.indexOf(backgroundStyle);
    const nextBg = BG_CYCLE[(currentBgIdx + 1) % BG_CYCLE.length];
    const activePack = getCharacterPack(activeCharacterId);
    const activeCopy = resolvePackCopy(activePack, locale);

    return (
      <header className="fixed top-3 left-3 right-3 z-30 h-13 px-3 rounded-[18px] hig-material flex items-center justify-between gap-2">
        {/* Left: Brand Link + Character Switcher Capsule */}
        <div className="flex items-center gap-2 min-w-0 pl-1">
          <BrandLinkWithGuide suffix={activeCopy.studioTitle} />
          <CharacterSwitcher
            activeCharacterId={activeCharacterId}
            onSelectCharacter={onSelectCharacter}
            loading={characterLoading}
          />
        </div>

        {/* Center: Segmented Mode Switcher */}
        <nav
          aria-label="Mode"
          className="flex items-center p-1 rounded-full gap-0.5 shrink-0"
          style={{
            background: 'var(--md-sys-color-surface-container-high)',
            border: '1px solid var(--md-sys-color-outline-variant)',
          }}
        >
          {MODE_ITEMS.map((item) => {
            const active = trackingMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                title={getModeLabel(item.id)}
                className="md3-interactive relative flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-medium cursor-pointer whitespace-nowrap"
                style={{
                  background: active ? 'var(--md-sys-color-primary)' : 'transparent',
                  color: active
                    ? 'var(--md-sys-color-on-primary)'
                    : 'var(--md-sys-color-on-surface-variant)',
                  boxShadow: active ? 'var(--hig-shadow-sm)' : 'none',
                }}
              >
                {item.icon}
                <span>{getModeLabel(item.id)}</span>
                {item.id === 'webcam' && faceDetected && (
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: active ? '#6EF24C' : '#238626' }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Command Palette + Stage Actions + Utilities */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title={t.commandHint}
            aria-label={t.commandPalette}
            className="md3-interactive flex items-center gap-1.5 h-8.5 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface-variant)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <Command className="w-3.5 h-3.5" />
            <kbd className="studio-kbd">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={() => onChangeRenderOptions({ showMeshWireframe: !showMeshWireframe })}
            className="md3-interactive flex items-center gap-1.5 h-8.5 px-2.5 rounded-full text-[12px] font-medium cursor-pointer"
            style={{
              background: showMeshWireframe
                ? 'var(--md-sys-color-secondary-container)'
                : 'var(--md-sys-color-surface-container)',
              color: showMeshWireframe
                ? 'var(--md-sys-color-on-secondary-container)'
                : 'var(--md-sys-color-on-surface-variant)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
            title={`${t.wireframe} (W)`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{t.wireframe}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeRenderOptions({ backgroundStyle: nextBg })}
            className="md3-interactive flex items-center gap-1.5 h-8.5 px-2.5 rounded-full text-[12px] font-medium cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface-variant)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
            title={t.switchBg}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{getBgLabel(backgroundStyle)}</span>
          </button>

          <button
            type="button"
            onClick={onSnapshot}
            className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer"
            style={{
              background: 'var(--md-sys-color-primary-container)',
              color: 'var(--md-sys-color-on-primary-container)',
            }}
            title={t.snapshot}
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t.snapshot}</span>
          </button>

          {petBridgeAvailable && onTogglePet && (
            <button
              type="button"
              disabled={petBusy}
              onClick={onTogglePet}
              className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
              style={{
                background: petOpen
                  ? 'var(--md-sys-color-primary)'
                  : 'var(--md-sys-color-secondary-container)',
                color: petOpen
                  ? 'var(--md-sys-color-on-primary)'
                  : 'var(--md-sys-color-on-secondary-container)',
                boxShadow: petOpen ? 'var(--hig-shadow-sm)' : 'none',
              }}
              title={petOpen ? t.petRecall : t.petMode}
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{petOpen ? t.petRunning : t.petMode}</span>
              {petOpen && (
                <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: '#6EF24C' }} />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label={extras.shortcutsTitle}
            title={`${extras.shortcutsTitle} (?)`}
            className="md3-interactive w-8.5 h-8.5 rounded-full flex items-center justify-center cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface-variant)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.githubTooltip}
            title={t.githubTooltip}
            className="md3-interactive hidden lg:flex w-8.5 h-8.5 rounded-full items-center justify-center cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <GitHubLogoIcon className="w-4 h-4" />
          </a>

          <a
            href={BILIBILI_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.biliTooltip}
            title={t.biliTooltip}
            className="md3-interactive hidden lg:flex w-8.5 h-8.5 rounded-full items-center justify-center cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <BilibiliLogoIcon className="w-4 h-4" />
          </a>

          <a
            href={X_POST_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.xPostTooltip}
            title={t.xPostTooltip}
            className="md3-interactive hidden lg:flex w-8.5 h-8.5 rounded-full items-center justify-center cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <XLogoIcon className="w-3.5 h-3.5" />
          </a>

          <LanguageSwitcher />

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={t.toggleTheme}
            title={`${t.toggleTheme} (D)`}
            className="md3-interactive w-8.5 h-8.5 rounded-full flex items-center justify-center cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>
    );
  }
);
