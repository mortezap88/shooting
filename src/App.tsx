import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, RotateCcw, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import {
  DebugPanel,
  type Ch1TelemetryRefs,
  type Ch2TelemetryRefs,
  type Ch3TelemetryRefs,
  type Ch4TelemetryRefs,
} from './components/DebugPanel';
import {
  DEFAULT_CH1_MOUNT_CONFIG,
  type BodycamMountConfig,
  type BodycamTelemetry,
} from './camera/bodycamRig';
import {
  DEFAULT_CH2_OPTICS_CONFIG,
  type Ch2OpticsConfig,
  type Ch2OpticsTelemetry,
} from './camera/bodycamOptics';
import {
  DEFAULT_CH3_PHYSIOLOGY_CONFIG,
  type Ch3PhysiologyConfig,
  type PhysiologySnapshot,
} from './player/physiologySystem';
import {
  DEFAULT_CH4_LOCOMOTION_CONFIG,
  type Ch4LocomotionConfig,
  type LocomotionSnapshot,
} from './player/locomotionSystem';
import { SimulationEngine, type FastHudFrame } from './sim/SimulationEngine';
import {
  DEFAULT_SIM_PARAMS,
  MAX_AMMO,
  type DiscreteHudState,
  type GameMode,
  type SimParams,
} from './sim/config';

const INITIAL_DISCRETE: DiscreteHudState = {
  mode: 'title',
  ammo: MAX_AMMO,
  maxAmmo: MAX_AMMO,
  isReloading: false,
  fireMode: 'semi',
  shots: 0,
  hits: 0,
  kills: 0,
  headshots: 0,
  targetHp: 100,
  targetAlive: true,
  corpseCount: 0,
  muted: false,
  debugOpen: false,
  showHitLabels: false,
  bodycamMode: true,
  opticsEnabled: true,
  showCrosshair: false,
  showLaser: false,
  lastHitPart: null,
  lastHitHeadshot: false,
};

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SimulationEngine | null>(null);

  // Direct DOM refs updated straight from the RAF loop (zero React re-renders per frame/shot!)
  const crosshairRef = useRef<HTMLDivElement | null>(null);
  const topTickRef = useRef<HTMLSpanElement | null>(null);
  const bottomTickRef = useRef<HTMLSpanElement | null>(null);
  const leftTickRef = useRef<HTMLSpanElement | null>(null);
  const rightTickRef = useRef<HTMLSpanElement | null>(null);
  const hitMarkerRef = useRef<HTMLDivElement | null>(null);
  const hitMarkerSvgRef = useRef<SVGSVGElement | null>(null);
  const partLabelRef = useRef<HTMLDivElement | null>(null);
  const distanceRef = useRef<HTMLDivElement | null>(null);
  const ammoValueRef = useRef<HTMLDivElement | null>(null);
  const ammoSubRef = useRef<HTMLDivElement | null>(null);
  const hpFillRef = useRef<HTMLDivElement | null>(null);
  const hpLabelRef = useRef<HTMLDivElement | null>(null);
  const hintRef = useRef<HTMLParagraphElement | null>(null);
  const flareRef = useRef<HTMLDivElement | null>(null);
  const telYprRef = useRef<HTMLSpanElement | null>(null);
  const telAngVelRef = useRef<HTMLSpanElement | null>(null);
  const telBreathRef = useRef<HTMLSpanElement | null>(null);
  const telMountPosRef = useRef<HTMLSpanElement | null>(null);
  const ch1TelemetryRefs = useMemo<Ch1TelemetryRefs>(
    () => ({
      ypr: telYprRef,
      angVel: telAngVelRef,
      breath: telBreathRef,
      mountPos: telMountPosRef,
    }),
    [],
  );

  const telFocusDistRef = useRef<HTMLSpanElement | null>(null);
  const telExpGainRef = useRef<HTMLSpanElement | null>(null);
  const telFrameMsRef = useRef<HTMLSpanElement | null>(null);
  const telRtFormatRef = useRef<HTMLSpanElement | null>(null);
  const ch2TelemetryRefs = useMemo<Ch2TelemetryRefs>(
    () => ({
      focusDist: telFocusDistRef,
      exposureGain: telExpGainRef,
      frameMs: telFrameMsRef,
      rtFormat: telRtFormatRef,
    }),
    [],
  );

  const telBpmRef = useRef<HTMLSpanElement | null>(null);
  const telAcuteRef = useRef<HTMLSpanElement | null>(null);
  const telBaseRef = useRef<HTMLSpanElement | null>(null);
  const telO2Ref = useRef<HTMLSpanElement | null>(null);
  const telBreathRateRef = useRef<HTMLSpanElement | null>(null);
  const telHoldRef = useRef<HTMLSpanElement | null>(null);
  const telTremorRef = useRef<HTMLSpanElement | null>(null);
  const telPhaseRef = useRef<HTMLSpanElement | null>(null);
  const ch3TelemetryRefs = useMemo<Ch3TelemetryRefs>(
    () => ({
      bpm: telBpmRef,
      acute: telAcuteRef,
      baseline: telBaseRef,
      o2Debt: telO2Ref,
      breathRate: telBreathRateRef,
      holdReserve: telHoldRef,
      tremor: telTremorRef,
      phase: telPhaseRef,
    }),
    [],
  );

  const telSpeedRef = useRef<HTMLSpanElement | null>(null);
  const telStanceRef = useRef<HTMLSpanElement | null>(null);
  const telStridePhaseRef = useRef<HTMLSpanElement | null>(null);
  const telLeanDegRef = useRef<HTMLSpanElement | null>(null);
  const telStrainRef = useRef<HTMLSpanElement | null>(null);
  const ch4TelemetryRefs = useMemo<Ch4TelemetryRefs>(
    () => ({
      speed: telSpeedRef,
      stance: telStanceRef,
      stridePhase: telStridePhaseRef,
      leanDeg: telLeanDegRef,
      balanceStrain: telStrainRef,
    }),
    [],
  );

  const initialMode: GameMode =
    typeof window !== 'undefined' && window.location.search.includes('autostart=1')
      ? 'playing'
      : 'title';

  const [hud, setHud] = useState<DiscreteHudState>({ ...INITIAL_DISCRETE, mode: initialMode });
  const [params, setParams] = useState<SimParams>({ ...DEFAULT_SIM_PARAMS });
  const [ch1Config, setCh1Config] = useState<BodycamMountConfig>({ ...DEFAULT_CH1_MOUNT_CONFIG });
  const [ch2Config, setCh2Config] = useState<Ch2OpticsConfig>({ ...DEFAULT_CH2_OPTICS_CONFIG });
  const [ch3Config, setCh3Config] = useState<Ch3PhysiologyConfig>({ ...DEFAULT_CH3_PHYSIOLOGY_CONFIG });
  const [ch4Config, setCh4Config] = useState<Ch4LocomotionConfig>({ ...DEFAULT_CH4_LOCOMOTION_CONFIG });

  const applyFastHud = useCallback((f: FastHudFrame) => {
    const gap = Math.round(6 + f.spread * 18);
    if (crosshairRef.current) {
      crosshairRef.current.style.opacity = f.isAiming ? '0' : '1';
    }
    if (topTickRef.current) topTickRef.current.style.top = `${-(gap + 6)}px`;
    if (bottomTickRef.current) bottomTickRef.current.style.top = `${gap}px`;
    if (leftTickRef.current) leftTickRef.current.style.left = `${-(gap + 6)}px`;
    if (rightTickRef.current) rightTickRef.current.style.left = `${gap}px`;

    if (hitMarkerRef.current) {
      hitMarkerRef.current.style.opacity = f.hitMarkerActive ? '1' : '0';
    }
    if (hitMarkerSvgRef.current) {
      hitMarkerSvgRef.current.setAttribute('stroke-width', f.hitMarkerHeadshot ? '2.8' : '2.2');
    }

    if (partLabelRef.current) {
      partLabelRef.current.textContent = f.hitPartLabel;
      partLabelRef.current.style.opacity = String(f.hitPartOpacity);
      partLabelRef.current.style.color = f.hitMarkerHeadshot ? '#b91c1c' : '#404040';
      partLabelRef.current.style.fontWeight = f.hitMarkerHeadshot ? '600' : '400';
    }

    if (distanceRef.current) {
      distanceRef.current.textContent = `${f.distance}m`;
    }
    if (ammoValueRef.current) {
      ammoValueRef.current.textContent = f.isReloading ? 'RLD' : String(f.ammo);
      ammoValueRef.current.style.color = f.isReloading
        ? '#a3a3a3'
        : f.ammo <= 5
          ? '#b91c1c'
          : '#171717';
    }
    if (ammoSubRef.current) {
      ammoSubRef.current.textContent =
        f.ammo === 0 && !f.isReloading ? 'PRESS R TO RELOAD' : '9×19MM MAG';
    }
    if (hpFillRef.current) {
      hpFillRef.current.style.width = `${Math.max(0, Math.min(100, f.targetHp))}%`;
    }
    if (hpLabelRef.current) {
      hpLabelRef.current.textContent = f.targetAlive ? `${f.targetHp} HP` : 'DOWN';
    }
    if (hintRef.current) {
      hintRef.current.style.opacity = f.isAiming ? '0.2' : '0.85';
    }
    if (flareRef.current) {
      flareRef.current.style.opacity = f.exposureFlare > 0.01 ? String((f.exposureFlare * 0.16).toFixed(3)) : '0';
    }
  }, []);

  const applyCh1Telemetry = useCallback((t: BodycamTelemetry) => {
    if (telYprRef.current) {
      telYprRef.current.textContent = `${t.yawDeg.toFixed(1)} / ${t.pitchDeg.toFixed(1)} / ${t.rollDeg.toFixed(1)}°`;
    }
    if (telAngVelRef.current) {
      telAngVelRef.current.textContent = `${t.angVelDeg.toFixed(1)} °/s`;
    }
    if (telBreathRef.current) {
      telBreathRef.current.textContent = t.breath.toFixed(2);
    }
    if (telMountPosRef.current) {
      telMountPosRef.current.textContent = `${t.mountX.toFixed(2)}, ${t.mountY.toFixed(2)}, ${t.mountZ.toFixed(2)}`;
    }
  }, []);

  const applyCh2Telemetry = useCallback((t: Ch2OpticsTelemetry) => {
    if (telFocusDistRef.current) {
      telFocusDistRef.current.textContent = `${t.focusDist.toFixed(1)} m`;
    }
    if (telExpGainRef.current) {
      telExpGainRef.current.textContent = `${t.exposureGain.toFixed(2)}×`;
    }
    if (telFrameMsRef.current) {
      telFrameMsRef.current.textContent = `${t.frameMs.toFixed(1)} ms`;
    }
    if (telRtFormatRef.current) {
      telRtFormatRef.current.textContent = t.rtFormat;
    }
  }, []);

  const applyCh3Telemetry = useCallback((s: PhysiologySnapshot) => {
    if (telBpmRef.current) telBpmRef.current.textContent = `${Math.round(s.bpm)}`;
    if (telAcuteRef.current) telAcuteRef.current.textContent = s.acuteSpike.toFixed(2);
    if (telBaseRef.current) telBaseRef.current.textContent = s.baselineStress.toFixed(2);
    if (telO2Ref.current) telO2Ref.current.textContent = s.oxygenDebt.toFixed(2);
    if (telBreathRateRef.current) telBreathRateRef.current.textContent = `${Math.round(s.breathRateBpm)}/m`;
    if (telHoldRef.current) telHoldRef.current.textContent = `${Math.round(s.holdBreathReserve * 100)}%`;
    if (telTremorRef.current) telTremorRef.current.textContent = s.tremorMagnitude.toFixed(2);
    if (telPhaseRef.current) telPhaseRef.current.textContent = s.phaseLabel;
  }, []);

  const applyCh4Telemetry = useCallback((s: LocomotionSnapshot) => {
    if (telSpeedRef.current) telSpeedRef.current.textContent = `${s.speedMps.toFixed(2)} m/s`;
    if (telStanceRef.current) telStanceRef.current.textContent = s.stanceLabel;
    if (telStridePhaseRef.current) telStridePhaseRef.current.textContent = s.stridePhase.toFixed(2);
    if (telLeanDegRef.current) {
      const deg = s.leanValue * 13.5;
      telLeanDegRef.current.textContent = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`;
    }
    if (telStrainRef.current) telStrainRef.current.textContent = s.balanceStrain.toFixed(2);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const engine = new SimulationEngine(el, initialMode, {
      onDiscreteState: (state) => {
        setHud(state);
        document.body.dataset.state = state.mode;
      },
      onFastHud: applyFastHud,
      onTelemetry: applyCh1Telemetry,
      onOpticsTelemetry: applyCh2Telemetry,
      onPhysiologyTelemetry: applyCh3Telemetry,
      onLocomotionTelemetry: applyCh4Telemetry,
      onRequestPause: () => {
        engineRef.current?.setMode('paused');
      },
    });
    engineRef.current = engine;
    document.body.dataset.state = initialMode;

    // Expose read-only state hook for automated physics verification (no debug UI clutter)
    (window as unknown as Record<string, unknown>).__SIM_ENGINE__ = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
      delete (window as unknown as Record<string, unknown>).__SIM_ENGINE__;
    };
    // Mount once strictly outside React state lifecycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStart = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    engineRef.current?.setMode('playing');
    engineRef.current?.requestLock();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.setMode('paused');
    engineRef.current?.exitLock();
  }, []);

  const handleResume = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    engineRef.current?.setMode('playing');
    engineRef.current?.requestLock();
  }, []);

  const handleReset = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.resetRange();
    if (hud.mode === 'paused') {
      eng.setMode('playing');
      eng.requestLock();
    }
  }, [hud.mode]);

  const handleToggleMute = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setMuted(!eng.audio.isMuted());
  }, []);

  const handleParamsChange = useCallback((partial: Partial<SimParams>) => {
    setParams((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateParams(partial);
      return next;
    });
  }, []);

  const handleCh1Change = useCallback((partial: Partial<BodycamMountConfig>) => {
    engineRef.current?.setCh1Config(partial);
    setCh1Config((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleCh1Reset = useCallback(() => {
    const next = engineRef.current?.resetCh1Config() ?? { ...DEFAULT_CH1_MOUNT_CONFIG };
    setCh1Config(next);
  }, []);

  const handleCh2Change = useCallback((partial: Partial<Ch2OpticsConfig>) => {
    engineRef.current?.setCh2Config(partial);
    setCh2Config((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleCh2Reset = useCallback(() => {
    const next = engineRef.current?.resetCh2Config() ?? { ...DEFAULT_CH2_OPTICS_CONFIG };
    setCh2Config(next);
  }, []);

  const handleTestFlashDip = useCallback(() => {
    engineRef.current?.triggerFlashDip(1.0);
  }, []);

  const handleCh3Change = useCallback((partial: Partial<Ch3PhysiologyConfig>) => {
    engineRef.current?.setCh3Config(partial);
    setCh3Config((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleCh3Reset = useCallback(() => {
    const next = engineRef.current?.resetCh3Config() ?? { ...DEFAULT_CH3_PHYSIOLOGY_CONFIG };
    setCh3Config(next);
  }, []);

  const handleStartleSpike = useCallback(() => {
    engineRef.current?.triggerStartleSpike();
  }, []);

  const handleMaxAdrenaline = useCallback(() => {
    engineRef.current?.setMaxAdrenaline();
  }, []);

  const handleExhaust = useCallback(() => {
    engineRef.current?.setExhausted();
  }, []);

  const handleCalmReset = useCallback(() => {
    engineRef.current?.calmResetPhysiology();
  }, []);

  const handleCh4Change = useCallback((partial: Partial<Ch4LocomotionConfig>) => {
    engineRef.current?.setCh4Config(partial);
    setCh4Config((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleCh4Reset = useCallback(() => {
    const next = engineRef.current?.resetCh4Config() ?? { ...DEFAULT_CH4_LOCOMOTION_CONFIG };
    setCh4Config(next);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (hud.mode === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStart();
        }
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (hud.debugOpen) {
          engineRef.current?.setDebugOpen(false);
          return;
        }
        if (hud.mode === 'playing') {
          e.preventDefault();
          handlePause();
        } else if (hud.mode === 'paused') {
          e.preventDefault();
          handleResume();
        }
      } else if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (e.code === 'KeyT' && hud.mode === 'playing') {
        handleReset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.mode, hud.debugOpen, handleStart, handlePause, handleResume, handleReset, handleToggleMute]);

  const headshotLabel = hud.headshots === 1 ? 'HEADSHOT' : 'HEADSHOTS';

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#f4f5f7] select-none"
      data-mode={hud.mode}
      data-ammo={hud.ammo}
      data-shots={hud.shots}
      data-hits={hud.hits}
      data-kills={hud.kills}
      data-headshots={hud.headshots}
      data-target-hp={hud.targetHp}
      data-fire-mode={hud.fireMode}
      data-corpses={hud.corpseCount}
      data-last-part={hud.lastHitPart ?? ''}
    >
      {/* Full-viewport decoupled 3D WebGL mount */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Legacy CSS vignette/grain removed: Chapter 2 WebGL2 optical pipeline renders authentic lens vignette, bezel & temporal ISO grain natively */}
      <div
        ref={flareRef}
        className="pointer-events-none fixed inset-0 z-[6] bg-amber-100"
        style={{ opacity: 0 }}
        aria-hidden="true"
      />

      {/* Center hipfire crosshair (hidden by default in Bodycam mode; toggleable in Tab Debug) */}
      {hud.mode === 'playing' && hud.showCrosshair && (
        <div
          ref={crosshairRef}
          className="pointer-events-none fixed left-1/2 top-1/2 z-10 transition-opacity duration-100"
          style={{ width: 0, height: 0 }}
          aria-hidden="true"
        >
          <span
            className="absolute rounded-full bg-neutral-900/60"
            style={{ width: 2, height: 2, left: -1, top: -1 }}
          />
          <span
            ref={topTickRef}
            className="absolute bg-neutral-900/65"
            style={{ width: 2, height: 6, left: -1, top: -12 }}
          />
          <span
            ref={bottomTickRef}
            className="absolute bg-neutral-900/65"
            style={{ width: 2, height: 6, left: -1, top: 6 }}
          />
          <span
            ref={leftTickRef}
            className="absolute bg-neutral-900/65"
            style={{ width: 6, height: 2, left: -12, top: -1 }}
          />
          <span
            ref={rightTickRef}
            className="absolute bg-neutral-900/65"
            style={{ width: 6, height: 2, left: 6, top: -1 }}
          />
        </div>
      )}

      {/* Hit confirmation tick & fleeting anatomical hit label */}
      {hud.mode === 'playing' && (
        <>
          <div
            ref={hitMarkerRef}
            className="pointer-events-none fixed left-1/2 top-1/2 z-10"
            style={{ width: 0, height: 0, opacity: 0 }}
            aria-hidden="true"
          >
            <svg
              ref={hitMarkerSvgRef}
              className="absolute text-[#b91c1c]"
              style={{ width: 24, height: 24, left: -12, top: -12 }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
            >
              <path d="M5 5l4.5 4.5M19 5l-4.5 4.5M5 19l4.5-4.5M19 19l-4.5-4.5" />
            </svg>
          </div>
          <div
            ref={partLabelRef}
            className="pointer-events-none fixed left-1/2 top-1/2 z-10 font-mono-tech text-[10px] tracking-widest uppercase"
            style={{ marginLeft: 18, marginTop: -8, opacity: 0 }}
            aria-hidden="true"
          />
        </>
      )}

      {/* PLAYING HUD */}
      {hud.mode === 'playing' && (
        <div className="pointer-events-none fixed inset-0 z-10">
          {/* Top-left compact readout */}
          <div className="fixed top-4 left-5 flex items-end gap-5 text-neutral-900">
            <div>
              <div ref={distanceRef} className="font-mono-tech text-2xl font-medium leading-none">
                18m
              </div>
              <div className="text-[10px] uppercase tracking-wider text-neutral-500 mt-1">
                Distance
              </div>
            </div>
            <div>
              <div className="font-mono-tech text-2xl font-medium leading-none">
                {hud.kills}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-neutral-500 mt-1">
                Kills
              </div>
            </div>
            <div className="pb-0.5">
              <div className="w-24 h-1.5 bg-neutral-300/80 rounded-full overflow-hidden">
                <div ref={hpFillRef} className="h-full bg-[#b91c1c]" style={{ width: '100%' }} />
              </div>
              <div
                ref={hpLabelRef}
                className="text-[10px] font-mono-tech uppercase tracking-wider text-neutral-500 mt-1.5 leading-none"
              >
                100 HP
              </div>
            </div>
          </div>

          {/* Top-right utility buttons */}
          <div className="pointer-events-auto fixed top-4 right-5 flex items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                engineRef.current?.toggleDebugPanel();
              }}
              aria-label="Toggle physics debug panel"
              aria-expanded={hud.debugOpen}
              className={`w-9 h-9 flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
                hud.debugOpen
                  ? 'border-neutral-900 bg-neutral-900 text-white'
                  : 'border-neutral-300 bg-white/85 text-neutral-700 hover:bg-white hover:text-neutral-950'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                handleToggleMute();
              }}
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              className="w-9 h-9 flex items-center justify-center rounded-md border border-neutral-300 bg-white/85 text-neutral-700 hover:bg-white hover:text-neutral-950 transition-colors cursor-pointer"
            >
              {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                handleReset();
              }}
              aria-label="Reset range"
              className="w-9 h-9 flex items-center justify-center rounded-md border border-neutral-300 bg-white/85 text-neutral-700 hover:bg-white hover:text-neutral-950 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                handlePause();
              }}
              aria-label="Pause"
              className="w-9 h-9 flex items-center justify-center rounded-md border border-neutral-300 bg-white/85 text-neutral-700 hover:bg-white hover:text-neutral-950 transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          {/* Bottom-right magazine counter & fire mode */}
          <div className="fixed bottom-4 right-5 text-right">
            <div className="flex items-baseline justify-end gap-1">
              <div ref={ammoValueRef} className="font-mono-tech text-3xl font-medium leading-none text-neutral-900">
                {hud.ammo}
              </div>
              <span className="font-mono-tech text-base text-neutral-400">/ {hud.maxAmmo}</span>
            </div>
            <div className="flex items-center justify-end gap-2 mt-1">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-neutral-200/80 text-neutral-700">
                {hud.fireMode}
              </span>
              <span ref={ammoSubRef} className="text-[10px] uppercase tracking-wider text-neutral-500">
                9×19MM MAG
              </span>
            </div>
          </div>

          {/* Bottom-left single-line control hint (never wraps or clips!) */}
          <p
            ref={hintRef}
            className="fixed bottom-4 left-5 max-w-[78vw] whitespace-nowrap truncate text-[11px] text-neutral-500 transition-opacity duration-150 hidden sm:block"
          >
            WASD Move · Q/E Lean · Z Crouch · Shift Sprint · C Breath · RMB Aim · LMB Fire · B Mode · R Reload · Tab Debug · Esc Pause
          </p>
        </div>
      )}

      {/* Collapsible Phase 1 Physics Debug Panel (hidden by default) */}
      <DebugPanel
        open={hud.debugOpen}
        params={{ ...params, fireMode: hud.fireMode }}
        ch1Config={ch1Config}
        ch1TelemetryRefs={ch1TelemetryRefs}
        ch2Config={ch2Config}
        ch2TelemetryRefs={ch2TelemetryRefs}
        ch3Config={ch3Config}
        ch3TelemetryRefs={ch3TelemetryRefs}
        ch4Config={ch4Config}
        ch4TelemetryRefs={ch4TelemetryRefs}
        corpseCount={hud.corpseCount}
        onChange={handleParamsChange}
        onCh1Change={handleCh1Change}
        onCh1Reset={handleCh1Reset}
        onCh2Change={handleCh2Change}
        onCh2Reset={handleCh2Reset}
        onCh3Change={handleCh3Change}
        onCh3Reset={handleCh3Reset}
        onCh4Change={handleCh4Change}
        onCh4Reset={handleCh4Reset}
        onStartleSpike={handleStartleSpike}
        onMaxAdrenaline={handleMaxAdrenaline}
        onExhaust={handleExhaust}
        onCalmReset={handleCalmReset}
        onTestFlashDip={handleTestFlashDip}
        onStepFrame={() => engineRef.current?.stepOneFrame()}
        onSpawnTarget={() => engineRef.current?.spawnTarget()}
        onClearPools={() => engineRef.current?.clearFloorAndPools()}
        onClose={() => engineRef.current?.setDebugOpen(false)}
      />

      {/* TITLE OVERLAY */}
      {hud.mode === 'title' && (
        <div className="fixed inset-0 z-20 flex flex-col justify-between p-8 sm:p-12 pointer-events-none">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-neutral-900 leading-none">
              PTR 9CT SBR
            </h1>
            <p className="text-sm text-neutral-500 tracking-wide">
              White Range
              <span className="mx-1.5 opacity-50" aria-hidden="true">·</span>
              18m Target
            </p>
          </div>

          <div className="flex flex-col items-start gap-4">
            <button
              type="button"
              data-start="true"
              onClick={handleStart}
              className="pointer-events-auto px-7 py-3 rounded-md bg-neutral-900 hover:bg-[#b91c1c] text-white font-display text-xl font-semibold tracking-wider leading-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            >
              Enter Range
            </button>
            <p className="text-xs text-neutral-500">
              WASD Move · Q/E Lean · Z Crouch · Shift Sprint · C Breath · RMB Aim · LMB Fire · B Mode · R Reload · Tab Debug
            </p>
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {hud.mode === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-white/55">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Paused"
            className="w-[320px] max-w-[90vw] p-6 rounded-lg bg-white border border-neutral-300 shadow-xl text-neutral-900"
          >
            <h2 className="font-display text-3xl font-bold tracking-tight leading-none">
              Paused
            </h2>
            <div className="grid grid-cols-3 gap-3 my-5 py-4 border-y border-neutral-200 text-center">
              <div>
                <div className="font-mono-tech text-xl font-medium">{hud.shots}</div>
                <div className="text-[11px] text-neutral-500 uppercase tracking-wider">Shots</div>
              </div>
              <div>
                <div className="font-mono-tech text-xl font-medium">{hud.kills}</div>
                <div className="text-[11px] text-neutral-500 uppercase tracking-wider">
                  {hud.kills === 1 ? 'Kill' : 'Kills'}
                </div>
              </div>
              <div>
                <div className="font-mono-tech text-xl font-medium">{hud.headshots}</div>
                <div className="text-[11px] text-neutral-500 uppercase tracking-wider">
                  {headshotLabel}
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleResume}
                className="w-full py-2.5 rounded-md bg-neutral-900 hover:bg-neutral-800 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="w-full py-2.5 rounded-md border border-neutral-300 hover:bg-neutral-100 text-neutral-800 text-sm font-medium transition-colors cursor-pointer"
              >
                Reset Range
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
