/**
 * Procedural Web Audio synthesizer for twin-turbofan whine, afterburner rumble,
 * silent B-2 glider airflow rush, and tactical waypoint/bay chimes.
 */
export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private muted = false;
  private active = false;

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.32, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.32;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Twin turbofan core whine
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 95;

      const oscFilter = ctx.createBiquadFilter();
      oscFilter.type = 'lowpass';
      oscFilter.frequency.value = 320;

      const eGain = ctx.createGain();
      eGain.gain.value = 0;

      osc.connect(oscFilter);
      oscFilter.connect(eGain);
      eGain.connect(master);
      osc.start();

      this.engineOsc = osc;
      this.engineGain = eGain;

      // Procedural noise buffer for aerodynamic glider wind & afterburner roar
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 420;
      wFilter.Q.value = 0.7;

      const wGain = ctx.createGain();
      wGain.gain.value = 0;

      noise.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);
      noise.start();

      this.windFilter = wFilter;
      this.windGain = wGain;
    } catch {
      // AudioContext unavailable in restricted headless contexts
    }
  }

  public updateFlightLoop(isPlaying: boolean, throttle: number, silentGlide: boolean, speedMs: number) {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;

    if (!isPlaying) {
      if (this.active) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
        this.windGain.gain.setTargetAtTime(0, now, 0.08);
        this.active = false;
      }
      return;
    }

    this.active = true;
    const effThrottle = silentGlide ? 0 : throttle;
    const targetFreq = 75 + effThrottle * 145 + (speedMs / 600) * 40;
    const targetEngineVol = silentGlide ? 0.005 : 0.04 + effThrottle * 0.14;
    const targetWindFreq = 260 + (speedMs / 450) * 900 + (silentGlide ? 180 : 0);
    const targetWindVol = Math.min(0.28, (speedMs / 400) * (silentGlide ? 0.22 : 0.16) + effThrottle * 0.1);

    this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.06);
    this.engineGain.gain.setTargetAtTime(targetEngineVol, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.08);
    this.windGain.gain.setTargetAtTime(targetWindVol, now, 0.08);
  }

  public playChime(type: 'ring' | 'toggle' | 'complete') {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.masterGain);

    if (type === 'ring') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'complete') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.1);
      osc.frequency.setValueAtTime(1046.5, now + 0.2);
      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.start(now);
      osc.stop(now + 0.58);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  public dispose() {
    try {
      this.engineOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
