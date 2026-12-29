import { useState, type RefObject } from 'react';
import type { BodycamMountConfig } from '../camera/bodycamRig';
import type { Ch2OpticsConfig, OpticsQuality } from '../camera/bodycamOptics';
import type { Ch3PhysiologyConfig } from '../player/physiologySystem';
import type { Ch4LocomotionConfig } from '../player/locomotionSystem';
import type { SimParams } from '../sim/config';

export interface Ch1TelemetryRefs {
  ypr: RefObject<HTMLSpanElement | null>;
  angVel: RefObject<HTMLSpanElement | null>;
  breath: RefObject<HTMLSpanElement | null>;
  mountPos: RefObject<HTMLSpanElement | null>;
}

export interface Ch2TelemetryRefs {
  focusDist: RefObject<HTMLSpanElement | null>;
  exposureGain: RefObject<HTMLSpanElement | null>;
  frameMs: RefObject<HTMLSpanElement | null>;
  rtFormat: RefObject<HTMLSpanElement | null>;
}

export interface Ch3TelemetryRefs {
  bpm: RefObject<HTMLSpanElement | null>;
  acute: RefObject<HTMLSpanElement | null>;
  baseline: RefObject<HTMLSpanElement | null>;
  o2Debt: RefObject<HTMLSpanElement | null>;
  breathRate: RefObject<HTMLSpanElement | null>;
  holdReserve: RefObject<HTMLSpanElement | null>;
  tremor: RefObject<HTMLSpanElement | null>;
  phase: RefObject<HTMLSpanElement | null>;
}

export interface Ch4TelemetryRefs {
  speed: RefObject<HTMLSpanElement | null>;
  stance: RefObject<HTMLSpanElement | null>;
  stridePhase: RefObject<HTMLSpanElement | null>;
  leanDeg: RefObject<HTMLSpanElement | null>;
  balanceStrain: RefObject<HTMLSpanElement | null>;
}

interface DebugPanelProps {
  open: boolean;
  params: SimParams;
  ch1Config: BodycamMountConfig;
  ch1TelemetryRefs: Ch1TelemetryRefs;
  ch2Config: Ch2OpticsConfig;
  ch2TelemetryRefs: Ch2TelemetryRefs;
  ch3Config: Ch3PhysiologyConfig;
  ch3TelemetryRefs: Ch3TelemetryRefs;
  ch4Config: Ch4LocomotionConfig;
  ch4TelemetryRefs: Ch4TelemetryRefs;
  corpseCount: number;
  onChange: (partial: Partial<SimParams>) => void;
  onCh1Change: (partial: Partial<BodycamMountConfig>) => void;
  onCh1Reset: () => void;
  onCh2Change: (partial: Partial<Ch2OpticsConfig>) => void;
  onCh2Reset: () => void;
  onCh3Change: (partial: Partial<Ch3PhysiologyConfig>) => void;
  onCh3Reset: () => void;
  onCh4Change: (partial: Partial<Ch4LocomotionConfig>) => void;
  onCh4Reset: () => void;
  onStartleSpike: () => void;
  onMaxAdrenaline: () => void;
  onExhaust: () => void;
  onCalmReset: () => void;
  onTestFlashDip: () => void;
  onStepFrame: () => void;
  onSpawnTarget: () => void;
  onClearPools: () => void;
  onClose: () => void;
}

export function DebugPanel({
  open,
  params,
  ch1Config,
  ch1TelemetryRefs,
  ch2Config,
  ch2TelemetryRefs,
  ch3Config,
  ch3TelemetryRefs,
  ch4Config,
  ch4TelemetryRefs,
  corpseCount,
  onChange,
  onCh1Change,
  onCh1Reset,
  onCh2Change,
  onCh2Reset,
  onCh3Change,
  onCh3Reset,
  onCh4Change,
  onCh4Reset,
  onStartleSpike,
  onMaxAdrenaline,
  onExhaust,
  onCalmReset,
  onTestFlashDip,
  onStepFrame,
  onSpawnTarget,
  onClearPools,
  onClose,
}: DebugPanelProps) {
  const [ch4Open, setCh4Open] = useState(true);
  const [ch3Open, setCh3Open] = useState(false);
  const [ch2Open, setCh2Open] = useState(false);
  const [ch1Open, setCh1Open] = useState(false);

  if (!open) return null;

  return (
    <aside
      aria-label="Physics debug panel"
      className="pointer-events-auto fixed top-16 right-6 z-40 w-[280px] max-h-[calc(100vh-152px)] overflow-y-auto rounded-lg border border-neutral-300 bg-white/95 p-3.5 text-neutral-900 shadow-lg text-xs"
    >
      <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-neutral-200">
        <span className="font-mono-tech font-semibold uppercase tracking-wider text-[11px]">
          Physics Debug (Tab)
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close debug panel"
          className="px-1.5 py-0.5 text-[10px] font-mono-tech uppercase rounded border border-neutral-300 hover:bg-neutral-100 cursor-pointer"
        >
          Close
        </button>
      </div>

      {/* Collapsible Chapter 4: Player Locomotion & Body Weight */}
      <div className="mb-2.5 pb-2 border-b border-neutral-200">
        <button
          type="button"
          onClick={() => setCh4Open((v) => !v)}
          aria-expanded={ch4Open}
          className="w-full flex items-center justify-between text-[10px] font-mono-tech font-semibold uppercase tracking-wider text-neutral-800 cursor-pointer mb-1.5"
        >
          <span>Ch.4 Locomotion &amp; Weight</span>
          <span className="text-neutral-400">{ch4Open ? '−' : '+'}</span>
        </button>

        {ch4Open && (
          <div className="space-y-1.5">
            <button
              type="button"
              aria-pressed={ch4Config.enabled}
              onClick={() => onCh4Change({ enabled: !ch4Config.enabled })}
              className={`w-full py-1 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                ch4Config.enabled
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
              }`}
            >
              Weighted Locomotion: {ch4Config.enabled ? 'ON' : 'OFF (Arcade Flat)'}
            </button>

            {/* Throttled ~10Hz Live Telemetry (direct DOM refs — zero per-frame React state!) */}
            <div className="rounded bg-neutral-100/90 border border-neutral-200 px-2 py-1 font-mono-tech text-[10px] leading-snug text-neutral-700 grid grid-cols-2 gap-x-3.5 gap-y-0.5">
              <div className="flex justify-between gap-1">
                <span className="text-neutral-500">Speed</span>
                <span ref={ch4TelemetryRefs.speed}>0.00 m/s</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-neutral-500">Stance</span>
                <span ref={ch4TelemetryRefs.stance} className="font-semibold text-neutral-900">Stand</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-neutral-500">Phase</span>
                <span ref={ch4TelemetryRefs.stridePhase}>0.00</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-neutral-500">Lean</span>
                <span ref={ch4TelemetryRefs.leanDeg}>0.0°</span>
              </div>
              <div className="flex justify-between col-span-2">
                <span className="text-neutral-500">Balance Strain</span>
                <span ref={ch4TelemetryRefs.balanceStrain}>0.00</span>
              </div>
            </div>

            <SliderRow
              id="dbg-ch4-walk"
              label="Walk Speed"
              value={ch4Config.walkSpeed}
              min={1.0}
              max={3.5}
              step={0.05}
              format={(v) => `${v.toFixed(2)} m/s`}
              onChange={(v) => onCh4Change({ walkSpeed: v })}
            />
            <SliderRow
              id="dbg-ch4-sprint"
              label="Sprint Speed"
              value={ch4Config.sprintSpeed}
              min={3.2}
              max={6.8}
              step={0.05}
              format={(v) => `${v.toFixed(2)} m/s`}
              onChange={(v) => onCh4Change({ sprintSpeed: v })}
            />
            <SliderRow
              id="dbg-ch4-weight"
              label="Accel / Decel Weight"
              value={ch4Config.accelDecelWeight}
              min={0.3}
              max={2.5}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ accelDecelWeight: v })}
            />
            <SliderRow
              id="dbg-ch4-heel"
              label="Heel-Strike Shock"
              value={ch4Config.heelStrikeShock}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ heelStrikeShock: v })}
            />
            <SliderRow
              id="dbg-ch4-sway"
              label="Figure-8 Sway"
              value={ch4Config.figure8Sway}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ figure8Sway: v })}
            />
            <SliderRow
              id="dbg-ch4-dip"
              label="Stopping Dip"
              value={ch4Config.stoppingDip}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ stoppingDip: v })}
            />
            <SliderRow
              id="dbg-ch4-bank"
              label="Strafe Bank"
              value={ch4Config.strafeBank}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ strafeBank: v })}
            />
            <SliderRow
              id="dbg-ch4-lean"
              label="Lean Arc & Roll"
              value={ch4Config.leanArcRoll}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ leanArcRoll: v })}
            />
            <SliderRow
              id="dbg-ch4-strain"
              label="Peek Unbalance Strain"
              value={ch4Config.peekUnbalanceStrain}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh4Change({ peekUnbalanceStrain: v })}
            />

            <button
              type="button"
              onClick={onCh4Reset}
              className="w-full py-1 rounded border border-neutral-300 bg-neutral-100 hover:bg-neutral-200 text-[10px] font-medium uppercase tracking-wide cursor-pointer"
            >
              Reset Ch.4 Defaults
            </button>
          </div>
        )}
      </div>

      {/* Collapsible Chapter 3: Stress, Adrenaline & Physiology System */}
      <div className="mb-3 pb-2.5 border-b border-neutral-200">
        <button
          type="button"
          onClick={() => setCh3Open((v) => !v)}
          aria-expanded={ch3Open}
          className="w-full flex items-center justify-between text-[10px] font-mono-tech font-semibold uppercase tracking-wider text-neutral-800 cursor-pointer mb-1.5"
        >
          <span>Ch.3 Stress &amp; Physiology</span>
          <span className="text-neutral-400">{ch3Open ? '−' : '+'}</span>
        </button>

        {ch3Open && (
          <div className="space-y-2">
            <button
              type="button"
              aria-pressed={ch3Config.enabled}
              onClick={() => onCh3Change({ enabled: !ch3Config.enabled })}
              className={`w-full py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                ch3Config.enabled
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
              }`}
            >
              Physiology System: {ch3Config.enabled ? 'ON' : 'OFF (Ch.1 Calm)'}
            </button>

            {/* Throttled ~10Hz Live Telemetry (direct DOM refs — zero per-frame React state!) */}
            <div className="rounded bg-neutral-100/90 border border-neutral-200 px-2 py-1.5 font-mono-tech text-[10px] leading-snug text-neutral-700 grid grid-cols-2 gap-x-2 gap-y-0.5">
              <div className="flex justify-between">
                <span className="text-neutral-500">BPM</span>
                <span ref={ch3TelemetryRefs.bpm}>66</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">State</span>
                <span ref={ch3TelemetryRefs.phase} className="font-semibold text-neutral-900">Calm</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Acute</span>
                <span ref={ch3TelemetryRefs.acute}>0.00</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Base</span>
                <span ref={ch3TelemetryRefs.baseline}>0.00</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">O₂ Debt</span>
                <span ref={ch3TelemetryRefs.o2Debt}>0.00</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Breath</span>
                <span ref={ch3TelemetryRefs.breathRate}>13/m</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Hold</span>
                <span ref={ch3TelemetryRefs.holdReserve}>100%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Tremor</span>
                <span ref={ch3TelemetryRefs.tremor}>0.00</span>
              </div>
            </div>

            {/* Action buttons */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={onStartleSpike}
                className="py-1 px-1.5 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[10px] font-medium cursor-pointer"
              >
                +Startle Spike
              </button>
              <button
                type="button"
                onClick={onMaxAdrenaline}
                className="py-1 px-1.5 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[10px] font-medium cursor-pointer"
              >
                Max Adrenaline
              </button>
              <button
                type="button"
                onClick={onExhaust}
                className="py-1 px-1.5 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[10px] font-medium cursor-pointer"
              >
                Exhaust (O₂)
              </button>
              <button
                type="button"
                onClick={onCalmReset}
                className="py-1 px-1.5 rounded border border-neutral-300 bg-neutral-100 hover:bg-neutral-200 text-[10px] font-medium cursor-pointer"
              >
                Calm Reset
              </button>
            </div>

            {/* 6 Sliders */}
            <SliderRow
              id="dbg-ch3-sens"
              label="Stress Sensitivity"
              value={ch3Config.stressSensitivity}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh3Change({ stressSensitivity: v })}
            />
            <SliderRow
              id="dbg-ch3-breath"
              label="Breath Heave Scale"
              value={ch3Config.breathHeaveScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh3Change({ breathHeaveScale: v })}
            />
            <SliderRow
              id="dbg-ch3-tremor"
              label="Tremor Scale"
              value={ch3Config.tremorScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh3Change({ tremorScale: v })}
            />
            <SliderRow
              id="dbg-ch3-pulse"
              label="Heartbeat Pulse Scale"
              value={ch3Config.heartbeatPulseScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh3Change({ heartbeatPulseScale: v })}
            />
            <SliderRow
              id="dbg-ch3-optics"
              label="Stress Optics Scale"
              value={ch3Config.stressOpticsScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh3Change({ stressOpticsScale: v })}
            />
            <SliderRow
              id="dbg-ch3-recovery"
              label="Recovery Speed"
              value={ch3Config.recoverySpeed}
              min={0.3}
              max={3.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh3Change({ recoverySpeed: v })}
            />

            <button
              type="button"
              onClick={onCh3Reset}
              className="w-full py-1 rounded border border-neutral-300 bg-neutral-100 hover:bg-neutral-200 text-[10px] font-medium uppercase tracking-wide cursor-pointer"
            >
              Reset Ch.3 Defaults
            </button>
          </div>
        )}
      </div>

      {/* Collapsible Chapter 2: Bodycam Optics, Sensor & Post-Process Physics */}
      <div className="mb-3 pb-2.5 border-b border-neutral-200">
        <button
          type="button"
          onClick={() => setCh2Open((v) => !v)}
          aria-expanded={ch2Open}
          className="w-full flex items-center justify-between text-[10px] font-mono-tech font-semibold uppercase tracking-wider text-neutral-800 cursor-pointer mb-1.5"
        >
          <span>Ch.2 Bodycam Optics</span>
          <span className="text-neutral-400">{ch2Open ? '−' : '+'}</span>
        </button>

        {ch2Open && (
          <div className="space-y-2">
            {/* Instant A/B Compare Toggle */}
            <button
              type="button"
              aria-pressed={ch2Config.enabled}
              onClick={() => onCh2Change({ enabled: !ch2Config.enabled })}
              className={`w-full py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                ch2Config.enabled
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
              }`}
            >
              Bodycam Optics: {ch2Config.enabled ? 'ON (3-Pass)' : 'OFF (Raw WebGL)'}
            </button>

            {/* Quality Preset */}
            <div>
              <div className="text-[10px] text-neutral-500 mb-1">Quality Preset</div>
              <div className="grid grid-cols-2 gap-1">
                {(['full', 'lite'] as OpticsQuality[]).map((q) => {
                  const active = ch2Config.quality === q;
                  return (
                    <button
                      key={q}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onCh2Change({ quality: q })}
                      className={`py-1 rounded border text-[10px] font-medium uppercase cursor-pointer ${
                        active
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                      }`}
                    >
                      {q === 'full' ? 'Full' : 'Lite'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Throttled ~10Hz Live Optics Telemetry (direct DOM refs — zero React per-frame state!) */}
            <div className="rounded bg-neutral-100/90 border border-neutral-200 px-2 py-1.5 font-mono-tech text-[10px] leading-snug text-neutral-700">
              <div className="flex justify-between">
                <span className="text-neutral-500">Focus Dist</span>
                <span ref={ch2TelemetryRefs.focusDist}>18.0 m</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Exposure</span>
                <span ref={ch2TelemetryRefs.exposureGain}>1.00×</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Frame MS</span>
                <span ref={ch2TelemetryRefs.frameMs}>0.0 ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">RT Format</span>
                <span ref={ch2TelemetryRefs.rtFormat}>HalfFloat</span>
              </div>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={onTestFlashDip}
                className="flex-1 py-1 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[10px] font-medium cursor-pointer"
              >
                Test Flash Dip
              </button>
              <button
                type="button"
                onClick={onCh2Reset}
                className="flex-1 py-1 rounded border border-neutral-300 bg-neutral-100 hover:bg-neutral-200 text-[10px] font-medium cursor-pointer"
              >
                Reset Ch.2
              </button>
            </div>

            {/* 13 Optics Sliders */}
            <SliderRow
              id="dbg-ch2-fov"
              label="Wide FOV"
              value={ch2Config.fov}
              min={72}
              max={102}
              step={1}
              format={(v) => `${Math.round(v)}°`}
              onChange={(v) => onCh2Change({ fov: v })}
            />
            <SliderRow
              id="dbg-ch2-k1"
              label="Barrel Distortion (k1)"
              value={ch2Config.k1}
              min={0.0}
              max={0.65}
              step={0.01}
              format={(v) => v.toFixed(2)}
              onChange={(v) => onCh2Change({ k1: v })}
            />
            <SliderRow
              id="dbg-ch2-zoom"
              label="UV Zoom Crop"
              value={ch2Config.uvZoom}
              min={0.65}
              max={1.05}
              step={0.01}
              format={(v) => v.toFixed(2)}
              onChange={(v) => onCh2Change({ uvZoom: v })}
            />
            <SliderRow
              id="dbg-ch2-bezel"
              label="Bezel Mask Tightness"
              value={ch2Config.bezelTightness}
              min={0.0}
              max={1.0}
              step={0.02}
              format={(v) => v.toFixed(2)}
              onChange={(v) => onCh2Change({ bezelTightness: v })}
            />
            <SliderRow
              id="dbg-ch2-rim"
              label="Bezel Rim Bleed"
              value={ch2Config.bezelRimBleed}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ bezelRimBleed: v })}
            />
            <SliderRow
              id="dbg-ch2-ca"
              label="Chromatic Aberration"
              value={ch2Config.chromaticAberration}
              min={0.0}
              max={2.5}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ chromaticAberration: v })}
            />
            <SliderRow
              id="dbg-ch2-dof"
              label="DoF Near Blur"
              value={ch2Config.dofBlur}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ dofBlur: v })}
            />
            <SliderRow
              id="dbg-ch2-mb"
              label="Motion Blur Shutter"
              value={ch2Config.motionBlur}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ motionBlur: v })}
            />
            <SliderRow
              id="dbg-ch2-rs"
              label="Rolling Shutter Skew"
              value={ch2Config.rollingShutter}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ rollingShutter: v })}
            />
            <SliderRow
              id="dbg-ch2-ae"
              label="Auto-Exposure Strength"
              value={ch2Config.autoExposure}
              min={0.0}
              max={1.5}
              step={0.05}
              format={(v) => v.toFixed(2)}
              onChange={(v) => onCh2Change({ autoExposure: v })}
            />
            <SliderRow
              id="dbg-ch2-bloom"
              label="Bloom / Halation"
              value={ch2Config.bloomHalation}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ bloomHalation: v })}
            />
            <SliderRow
              id="dbg-ch2-grain"
              label="ISO Grain"
              value={ch2Config.isoGrain}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onCh2Change({ isoGrain: v })}
            />
            <SliderRow
              id="dbg-ch2-sharpen"
              label="ISP Sharpen"
              value={ch2Config.ispSharpen}
              min={0.0}
              max={1.0}
              step={0.05}
              format={(v) => v.toFixed(2)}
              onChange={(v) => onCh2Change({ ispSharpen: v })}
            />
          </div>
        )}
      </div>

      {/* Collapsible Chapter 1: Chest-Mounted Camera Rig */}
      <div className="mb-3 pb-2.5 border-b border-neutral-200">
        <button
          type="button"
          onClick={() => setCh1Open((v) => !v)}
          aria-expanded={ch1Open}
          className="w-full flex items-center justify-between text-[10px] font-mono-tech font-semibold uppercase tracking-wider text-neutral-800 cursor-pointer mb-1.5"
        >
          <span>Ch.1 Bodycam Mount</span>
          <span className="text-neutral-400">{ch1Open ? '−' : '+'}</span>
        </button>

        {ch1Open && (
          <div className="space-y-2">
            {/* Instant A/B Compare Toggle */}
            <button
              type="button"
              aria-pressed={ch1Config.enabled}
              onClick={() => onCh1Change({ enabled: !ch1Config.enabled })}
              className={`w-full py-1.5 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                ch1Config.enabled
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
              }`}
            >
              Bodycam Mount: {ch1Config.enabled ? 'ON (Chest)' : 'OFF (1.68m FPS)'}
            </button>

            {/* Mount Side Selector */}
            <div>
              <div className="text-[10px] text-neutral-500 mb-1">Mount Side</div>
              <div className="grid grid-cols-3 gap-1">
                {[
                  { label: 'Left', x: -0.06 },
                  { label: 'Center', x: 0.0 },
                  { label: 'Right', x: 0.06 },
                ].map((opt) => {
                  const active = Math.abs(ch1Config.mountX - opt.x) < 0.005;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onCh1Change({ mountX: opt.x })}
                      className={`py-1 rounded border text-[10px] font-medium cursor-pointer ${
                        active
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Throttled ~10Hz Live Telemetry (direct DOM refs — zero React per-frame state!) */}
            <div className="rounded bg-neutral-100/90 border border-neutral-200 px-2 py-1.5 font-mono-tech text-[10px] leading-snug text-neutral-700">
              <div className="flex justify-between">
                <span className="text-neutral-500">Y/P/R</span>
                <span ref={ch1TelemetryRefs.ypr}>0.0 / 0.0 / -1.4°</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">AngVel</span>
                <span ref={ch1TelemetryRefs.angVel}>0.0 °/s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Breath</span>
                <span ref={ch1TelemetryRefs.breath}>0.00</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Mount</span>
                <span ref={ch1TelemetryRefs.mountPos}>-0.06, 1.36, -0.18</span>
              </div>
            </div>

            {/* Chapter 1 Mount & Spring Sliders */}
            <SliderRow
              id="dbg-ch1-height"
              label="Mount Height (Y)"
              value={ch1Config.mountY}
              min={1.15}
              max={1.65}
              step={0.01}
              format={(v) => `${v.toFixed(2)} m`}
              onChange={(v) => onCh1Change({ mountY: v })}
            />
            <SliderRow
              id="dbg-ch1-arc"
              label="Forward Spine Arc (-Z)"
              value={ch1Config.mountZ}
              min={0.0}
              max={0.32}
              step={0.01}
              format={(v) => `-${v.toFixed(2)} m`}
              onChange={(v) => onCh1Change({ mountZ: v })}
            />
            <SliderRow
              id="dbg-ch1-cant"
              label="Static Strap Cant"
              value={ch1Config.staticStrapCantDeg}
              min={-4.0}
              max={4.0}
              step={0.1}
              format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}°`}
              onChange={(v) => onCh1Change({ staticStrapCantDeg: v })}
            />
            <SliderRow
              id="dbg-ch1-bank"
              label="Turn Roll Banking"
              value={ch1Config.rollBankScale}
              min={0.0}
              max={2.5}
              step={0.05}
              format={(v) => `${v.toFixed(2)}x`}
              onChange={(v) => onCh1Change({ rollBankScale: v })}
            />
            <SliderRow
              id="dbg-ch1-twist"
              label="Pitch-Coupled Twist"
              value={ch1Config.pitchTwistScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}x`}
              onChange={(v) => onCh1Change({ pitchTwistScale: v })}
            />
            <SliderRow
              id="dbg-ch1-inertia"
              label="Inertia / Lag"
              value={ch1Config.inertiaScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}x`}
              onChange={(v) => onCh1Change({ inertiaScale: v })}
            />
            <SliderRow
              id="dbg-ch1-slop"
              label="Stop-Rebound Slop"
              value={ch1Config.stopSlopScale}
              min={0.0}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}x`}
              onChange={(v) => onCh1Change({ stopSlopScale: v })}
            />
            <SliderRow
              id="dbg-ch1-drift"
              label="Idle Drift / Breathing"
              value={ch1Config.idleDriftScale}
              min={0.0}
              max={2.5}
              step={0.05}
              format={(v) => `${v.toFixed(2)}x`}
              onChange={(v) => onCh1Change({ idleDriftScale: v })}
            />

            <button
              type="button"
              onClick={onCh1Reset}
              className="w-full py-1 rounded border border-neutral-300 bg-neutral-100 hover:bg-neutral-200 text-[10px] font-medium uppercase tracking-wide cursor-pointer"
            >
              Reset Ch.1 Defaults
            </button>
          </div>
        )}
      </div>

      {/* Time Scale + Step Frame */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1">
          <label htmlFor="dbg-timescale" className="text-[11px] text-neutral-600">
            Time Scale
          </label>
          <span className="font-mono-tech text-[11px]">{params.timeScale.toFixed(2)}x</span>
        </div>
        <input
          id="dbg-timescale"
          type="range"
          min={0.05}
          max={1.0}
          step={0.05}
          value={params.timeScale}
          onChange={(e) => onChange({ timeScale: parseFloat(e.target.value) })}
          className="w-full accent-neutral-900"
        />
        <div className="flex gap-1.5 mt-1.5">
          <button
            type="button"
            onClick={() => onChange({ physicsPaused: !params.physicsPaused })}
            className={`flex-1 py-1 rounded border text-[11px] font-medium cursor-pointer ${
              params.physicsPaused
                ? 'bg-[#b91c1c] text-white border-[#b91c1c]'
                : 'bg-neutral-100 text-neutral-800 border-neutral-300 hover:bg-neutral-200'
            }`}
          >
            {params.physicsPaused ? 'Resume Sim' : 'Freeze Sim'}
          </button>
          <button
            type="button"
            onClick={onStepFrame}
            className="flex-1 py-1 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-medium cursor-pointer"
          >
            Step 1/120s
          </button>
        </div>
      </div>

      {/* Optics & Sighting Toggles */}
      <div className="mb-3 pt-2 border-t border-neutral-200">
        <div className="text-[10px] font-mono-tech uppercase tracking-wider text-neutral-500 mb-1.5">
          Optics &amp; Sighting
        </div>
        <div className="grid grid-cols-3 gap-1.5 mb-2">
          {[
            { key: 'opticsEnabled', label: 'Optics' },
            { key: 'showCrosshair', label: 'Crosshair' },
            { key: 'showLaser', label: 'Laser' },
          ].map(({ key, label }) => {
            const active = Boolean(params[key as keyof SimParams]);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ [key]: !active } as Partial<SimParams>)}
                className={`py-1 px-1.5 rounded border text-[10px] font-medium cursor-pointer ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <SliderRow
          id="dbg-fov"
          label="Bodycam FOV"
          value={params.bodycamFov}
          min={70}
          max={95}
          step={1}
          format={(v) => `${Math.round(v)}°`}
          onChange={(v) => onChange({ bodycamFov: v })}
        />
      </div>

      {/* Wireframe Overlays */}
      <div className="mb-3 pt-2 border-t border-neutral-200">
        <div className="text-[10px] font-mono-tech uppercase tracking-wider text-neutral-500 mb-1.5">
          Wireframe Overlays
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { key: 'showHitboxes', label: 'Hitboxes' },
            { key: 'showJoints', label: 'Joints' },
            { key: 'showCom', label: 'CoM' },
            { key: 'showRays', label: 'Last 5 Rays' },
            { key: 'showHitLabels', label: 'Hit Labels' },
          ].map(({ key, label }) => {
            const active = Boolean(params[key as keyof SimParams]);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ [key]: !active } as Partial<SimParams>)}
                className={`py-1 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Physics Sliders */}
      <div className="space-y-2 pt-2 border-t border-neutral-200 mb-3">
        <SliderRow
          id="dbg-gravity"
          label="Gravity"
          value={params.gravity}
          min={-20}
          max={-1}
          step={0.1}
          format={(v) => `${v.toFixed(1)} m/s²`}
          onChange={(v) => onChange({ gravity: v })}
        />
        <SliderRow
          id="dbg-impulse"
          label="Bullet Impulse"
          value={params.bulletImpulse}
          min={4}
          max={45}
          step={0.5}
          format={(v) => `${v.toFixed(1)} N·s`}
          onChange={(v) => onChange({ bulletImpulse: v })}
        />
        <SliderRow
          id="dbg-corpse-impulse"
          label="Corpse Impulse"
          value={params.corpseImpulseScale}
          min={0.1}
          max={1.0}
          step={0.02}
          format={(v) => `${v.toFixed(2)}x`}
          onChange={(v) => onChange({ corpseImpulseScale: v })}
        />
        <SliderRow
          id="dbg-damping"
          label="Joint Damping"
          value={params.jointDamping}
          min={0.1}
          max={0.9}
          step={0.02}
          format={(v) => v.toFixed(2)}
          onChange={(v) => onChange({ jointDamping: v })}
        />
        <SliderRow
          id="dbg-decay"
          label="Muscle Decay Time"
          value={params.muscleDecayTime}
          min={0.2}
          max={1.0}
          step={0.02}
          format={(v) => `${v.toFixed(2)}s`}
          onChange={(v) => onChange({ muscleDecayTime: v })}
        />
        <SliderRow
          id="dbg-recoil"
          label="Recoil Strength"
          value={params.recoilStrength}
          min={0}
          max={2.0}
          step={0.05}
          format={(v) => `${v.toFixed(2)}x`}
          onChange={(v) => onChange({ recoilStrength: v })}
        />
      </div>

      {/* Testing Actions */}
      <div className="pt-2 border-t border-neutral-200 space-y-1.5">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ keepCorpses: !params.keepCorpses })}
            className={`flex-1 py-1 rounded border text-[11px] font-medium cursor-pointer ${
              params.keepCorpses
                ? 'bg-neutral-900 text-white border-neutral-900'
                : 'bg-white text-neutral-700 border-neutral-300'
            }`}
          >
            Corpses: {params.keepCorpses ? `ON (${corpseCount})` : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onChange({ fireMode: params.fireMode === 'semi' ? 'auto' : 'semi' })}
            className="flex-1 py-1 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-medium uppercase cursor-pointer"
          >
            Mode: {params.fireMode}
          </button>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={onSpawnTarget}
            className="flex-1 py-1 rounded border border-neutral-300 bg-neutral-100 hover:bg-neutral-200 text-[11px] font-medium cursor-pointer"
          >
            Spawn Target
          </button>
          <button
            type="button"
            onClick={onClearPools}
            className="flex-1 py-1 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-medium cursor-pointer"
          >
            Clear Pools
          </button>
        </div>
      </div>
    </aside>
  );
}

function SliderRow({
  id,
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-0.5">
        <label htmlFor={id} className="text-[11px] text-neutral-600">
          {label}
        </label>
        <span className="font-mono-tech text-[11px]">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-neutral-900"
      />
    </div>
  );
}
