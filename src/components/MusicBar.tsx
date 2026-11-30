import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ListMusic,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import type { AudioTrack } from '../types/launcher';
import { fmtTrackTime } from '../utils/format';
import { MusicVisualizer } from './MusicVisualizer';

interface MusicBarProps {
  currentTrack: AudioTrack | null;
  queue: AudioTrack[];
  activeIdx: number;
  playing: boolean;
  currentTime: number;
  duration: number;
  progressPct: number;
  shuffle: boolean;
  repeat: 'none' | 'all' | 'one';
  collapsed?: boolean;
  needsMediaPermission?: boolean;
  onOpenSourceApp?: () => void;
  onGrantMediaAccess?: () => void;
  onToggleCollapse?: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekRatio: (ratio: number) => void;
  onPickFiles: (append?: boolean) => void;
  onPlayIndex: (i: number) => void;
  onRemoveTrack: (id: string) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  getFrequencyData?: (out: Uint8Array<ArrayBuffer>) => boolean;
}

export const MusicBar: React.FC<MusicBarProps> = ({
  currentTrack,
  queue,
  activeIdx,
  playing,
  currentTime,
  duration,
  progressPct,
  shuffle,
  repeat,
  collapsed = false,
  needsMediaPermission = false,
  onOpenSourceApp,
  onGrantMediaAccess,
  onToggleCollapse,
  onTogglePlay,
  onPrev,
  onNext,
  onSeekRatio,
  onPickFiles,
  onPlayIndex,
  onRemoveTrack,
  onToggleShuffle,
  onCycleRepeat,
  getFrequencyData,
}) => {
  const [playlistOpen, setPlaylistOpen] = useState(false);

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    onSeekRatio(ratio);
  };

  if (collapsed) {
    return (
      <div className="anim-slide-up anim-delay-2 absolute left-3 bottom-2.5 z-10 min-h-[2.5rem] py-1 max-w-[260px] bg-[var(--pbg)] border border-[var(--pbd)] rounded-xl flex items-center gap-2 px-1.5 pr-2 backdrop-blur-xl shadow-lg overflow-hidden">
        <button
          onClick={onTogglePlay}
          aria-label={playing ? 'Пауза' : 'Играть'}
          className="grid place-items-center w-7 h-7 rounded-lg bg-[var(--blue)] text-[var(--onb)] shrink-0 active:scale-95 transition-transform"
        >
          {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
        </button>
        <button
          onClick={() => (currentTrack ? onToggleCollapse?.() : onPickFiles(false))}
          className="min-w-0 flex-1 text-left"
          title={currentTrack ? currentTrack.title : 'Выбрать трек'}
        >
          <span className="block text-xs font-medium truncate">
            {currentTrack ? currentTrack.title : 'Нет трека'}
          </span>
        </button>
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            title="Развернуть плеер"
            aria-label="Развернуть плеер"
            className="grid place-items-center w-7 h-7 rounded-lg hover:bg-[var(--panel2)] text-[var(--ico2)] shrink-0"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        )}
        <div
          className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--pgt)] pointer-events-none"
          aria-hidden="true"
        >
          <div className="h-full bg-[var(--blue)]" style={{ width: `${progressPct.toFixed(1)}%` }} />
        </div>
      </div>
    );
  }

  return (
    <>
      {playlistOpen && (
        <div
          className="anim-popover absolute inset-x-3 bottom-[4.5rem] z-20 max-h-[210px] flex flex-col rounded-2xl bg-[var(--pbg)] border border-[var(--pbd)] backdrop-blur-xl shadow-2xl overflow-hidden"
          role="dialog"
          aria-label="Очередь воспроизведения"
        >
          <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--psep)]">
            <span className="text-sm font-semibold">Плейлист ({queue.length})</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onPickFiles(true)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--panel2)] text-xs font-medium hover:opacity-90"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить
              </button>
              <button
                onClick={() => setPlaylistOpen(false)}
                aria-label="Закрыть плейлист"
                className="p-1.5 rounded-lg hover:bg-[var(--panel2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="overflow-y-auto no-scrollbar divide-y divide-[var(--psep)]/40">
            {queue.length === 0 ? (
              <div className="p-4 text-center text-sm text-[var(--muted)]">
                Треки не добавлены. Нажмите «Добавить» для выбора аудиофайлов с устройства.
              </div>
            ) : (
              queue.map((t, i) => (
                <div
                  key={t.id}
                  className={`flex items-center gap-3 px-4 py-2 cursor-pointer hover:bg-[var(--panel2)] ${
                    i === activeIdx ? 'bg-[var(--panel2)]' : ''
                  }`}
                  onClick={() => onPlayIndex(i)}
                >
                  <span className="w-5 text-xs text-[var(--muted)] tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm font-medium truncate ${i === activeIdx ? 'text-[var(--blue)]' : ''}`}>
                      {t.title}
                    </div>
                    {t.artist && <div className="text-xs text-[var(--muted)] truncate">{t.artist}</div>}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTrack(t.id);
                    }}
                    aria-label="Удалить трек"
                    className="p-1.5 text-[var(--muted)] hover:text-[#ff5a5f]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="anim-slide-up anim-delay-2 absolute left-3 right-3 bottom-2.5 z-10 min-h-[3.5rem] py-1.5 bg-[var(--pbg)] border border-[var(--pbd)] rounded-2xl flex items-center px-2.5 md:px-3 gap-2.5 backdrop-blur-xl shadow-lg overflow-hidden">
        {/* Transport controls */}
        <div className="flex items-center gap-0.5 pr-2.5 border-r border-[var(--psep)] shrink-0">
          <button
            onClick={onPrev}
            aria-label="Назад"
            className="grid place-items-center w-8 h-8 rounded-lg hover:bg-[var(--panel2)] text-[var(--pt)]"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>
          <button
            onClick={onTogglePlay}
            aria-label={playing ? 'Пауза' : 'Играть'}
            className="grid place-items-center w-9 h-9 rounded-full bg-[var(--blue)] text-[var(--onb)] shadow-sm active:scale-95 transition-transform"
          >
            {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            onClick={onNext}
            aria-label="Вперёд"
            className="grid place-items-center w-8 h-8 rounded-lg hover:bg-[var(--panel2)] text-[var(--pt)]"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>
        </div>

        {/* Cover + Track info */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            onClick={() => {
              if (currentTrack?.isExternal && onOpenSourceApp) {
                onOpenSourceApp();
              } else {
                onPickFiles(false);
              }
            }}
            title={
              currentTrack?.isExternal
                ? `Открыть ${currentTrack.sourceApp || 'приложение'}`
                : 'Нажмите, чтобы выбрать треки'
            }
            aria-label={currentTrack?.isExternal ? 'Открыть приложение плеера' : 'Выбрать аудиофайлы'}
            className="w-9 h-9 shrink-0 rounded-lg overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
            style={{
              background: currentTrack?.art
                ? `url("${currentTrack.art}") center/cover`
                : 'radial-gradient(circle, #ffda42 0 10%, #f34c71 11% 25%, #168cff 26% 38%, #18a76c 39% 50%, #20283b 51%)',
            }}
          />
          <div className="min-w-0 flex-1">
            <b className="block text-xs md:text-sm font-semibold truncate leading-tight">
              {currentTrack ? currentTrack.title : 'Нет трека'}
            </b>
            <div className="flex items-center gap-1.5 text-[0.6875rem] text-[var(--muted)] truncate leading-tight mt-0.5">
              {currentTrack?.isExternal && currentTrack.sourceApp && (
                <span className="inline-flex items-center gap-1 text-[var(--blue)] font-medium shrink-0">
                  <Radio className="w-3 h-3" />
                  {currentTrack.sourceApp} ·
                </span>
              )}
              <span className="truncate">
                {currentTrack
                  ? currentTrack.artist || currentTrack.album || (currentTrack.isExternal ? 'Музыка / Радио' : 'Локальный файл')
                  : needsMediaPermission
                  ? 'Разрешите перехват музыки или выберите файлы'
                  : 'Нажмите на обложку для выбора'}
              </span>
              {duration > 0 && (
                <span className="shrink-0 tabular-nums text-[var(--tt)]">
                  · {fmtTrackTime(currentTime)} / {fmtTrackTime(duration)}
                </span>
              )}
            </div>
          </div>
          {currentTrack && (
            <div className="hidden sm:block w-11 h-5 shrink-0 overflow-hidden">
              <MusicVisualizer
                playing={playing}
                isExternal={Boolean(currentTrack.isExternal)}
                trackKey={currentTrack.id || currentTrack.title}
                getFrequencyData={getFrequencyData}
                variant="compact"
                barCount={8}
              />
            </div>
          )}
        </div>

        {/* Utility controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          {needsMediaPermission && onGrantMediaAccess && !currentTrack?.isExternal && (
            <button
              onClick={onGrantMediaAccess}
              title="Разрешить перехват музыки и радио"
              aria-label="Разрешить перехват музыки и радио"
              className="grid place-items-center w-8 h-8 rounded-lg text-[var(--blue)] hover:bg-[var(--panel2)] transition-colors"
            >
              <Radio className="w-4 h-4" />
            </button>
          )}
          {!currentTrack?.isExternal && (
            <>
              <button
                onClick={onToggleShuffle}
                title="Перемешать"
                aria-label="Перемешать"
                className={`hidden sm:grid place-items-center w-8 h-8 rounded-lg transition-colors ${
                  shuffle ? 'text-[var(--blue)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={onCycleRepeat}
                title={`Повтор: ${repeat === 'one' ? 'один трек' : repeat === 'all' ? 'все' : 'выкл'}`}
                aria-label="Повтор"
                className={`hidden sm:grid place-items-center w-8 h-8 rounded-lg transition-colors ${
                  repeat !== 'none' ? 'text-[var(--blue)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {repeat === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
          <button
            onClick={() => setPlaylistOpen((v) => !v)}
            title="Плейлист"
            aria-label="Плейлист"
            className={`grid place-items-center w-8 h-8 rounded-lg transition-colors ${
              playlistOpen ? 'bg-[var(--blue)] text-[var(--onb)]' : 'hover:bg-[var(--panel2)] text-[var(--ico2)]'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>
          {onToggleCollapse && (
            <button
              onClick={() => {
                setPlaylistOpen(false);
                onToggleCollapse();
              }}
              title="Свернуть плеер"
              aria-label="Свернуть плеер"
              className="grid place-items-center w-8 h-8 rounded-lg hover:bg-[var(--panel2)] text-[var(--ico2)]"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Slim integrated bottom-edge scrubber */}
        <div
          onClick={handleSeekClick}
          role="slider"
          aria-label="Перемотка трека"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progressPct)}
          className="absolute inset-x-0 bottom-0 h-2.5 flex items-end cursor-pointer group"
        >
          <div className="w-full h-[3px] group-hover:h-[5px] bg-[var(--pgt)] transition-all">
            <div
              className="h-full bg-[var(--blue)] transition-[width] duration-150"
              style={{ width: `${progressPct.toFixed(1)}%` }}
            />
          </div>
        </div>
      </div>
    </>
  );
};

