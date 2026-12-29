'use client'

export type AmbientKind = 'off' | 'rain' | 'hearth' | 'breeze'

// Synthesizer suara relaksasi 100% offline memakai Web Audio API (tanpa unduh MP3).
class AmbientEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private activeNodes: AudioNode[] = []
  private timers: number[] = []
  private kind: AmbientKind = 'off'
  private volume = 0.35

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!this.ctx) {
      this.ctx = new AudioCtx()
      this.master = this.ctx.createGain()
      this.master.gain.value = 0
      this.master.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown', seconds = 4): AudioBuffer {
    const length = ctx.sampleRate * seconds
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const out = buffer.getChannelData(0)
    if (type === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + w * 0.0555179
        b1 = 0.99332 * b1 + w * 0.0750759
        b2 = 0.96900 * b2 + w * 0.1538520
        b3 = 0.86650 * b3 + w * 0.3104856
        b4 = 0.55000 * b4 + w * 0.5329522
        b5 = -0.7616 * b5 - w * 0.0168980
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045
        b6 = w * 0.115926
      }
    } else {
      let last = 0
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1
        last = (last + 0.02 * w) / 1.02
        out[i] = last * 0.45
      }
    }
    return buffer
  }

  private stopSources() {
    for (const t of this.timers) window.clearTimeout(t)
    this.timers = []
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          ;(node as AudioScheduledSourceNode).stop()
        }
        node.disconnect()
      } catch {
        // Abaikan node yang sudah berhenti.
      }
    }
    this.activeNodes = []
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol))
    if (this.ctx && this.master && this.kind !== 'off') {
      this.master.gain.setTargetAtTime(this.volume * 0.55, this.ctx.currentTime, 0.12)
    }
  }

  setAmbient(next: AmbientKind, vol?: number) {
    if (vol !== undefined) this.volume = Math.max(0, Math.min(1, vol))
    this.kind = next
    if (next === 'off') {
      if (this.ctx && this.master) {
        this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12)
      }
      const timer = window.setTimeout(() => {
        if (this.kind === 'off') this.stopSources()
      }, 320)
      this.timers.push(timer)
      return
    }

    const ctx = this.ensureContext()
    if (!ctx || !this.master) return
    this.stopSources()

    if (next === 'rain') {
      // Lapisan hujan lembut (pink noise tersaring) + rintik halus acak.
      const src = ctx.createBufferSource()
      src.buffer = this.createNoiseBuffer(ctx, 'pink', 5)
      src.loop = true

      const low = ctx.createBiquadFilter()
      low.type = 'lowpass'
      low.frequency.value = 1450

      const high = ctx.createBiquadFilter()
      high.type = 'highpass'
      high.frequency.value = 240

      const gain = ctx.createGain()
      gain.gain.value = 0.85

      src.connect(high).connect(low).connect(gain).connect(this.master)
      src.start()
      this.activeNodes.push(src, high, low, gain)

      const drip = () => {
        if (this.kind !== 'rain' || !this.ctx || !this.master) return
        const now = this.ctx.currentTime
        const osc = this.ctx.createOscillator()
        const g = this.ctx.createGain()
        const f = 900 + Math.random() * 1400
        osc.type = 'sine'
        osc.frequency.setValueAtTime(f, now)
        osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.045)
        g.gain.setValueAtTime(0.0001, now)
        g.gain.linearRampToValueAtTime(0.03 + Math.random() * 0.03, now + 0.006)
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055)
        osc.connect(g).connect(this.master)
        osc.start(now)
        osc.stop(now + 0.06)
        this.timers.push(window.setTimeout(drip, 180 + Math.random() * 680))
      }
      this.timers.push(window.setTimeout(drip, 350))
    } else if (next === 'hearth') {
      // Perapian hangat: dengung rendah lembut + percikan kayu halus.
      const src = ctx.createBufferSource()
      src.buffer = this.createNoiseBuffer(ctx, 'brown', 5)
      src.loop = true

      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 340

      const gain = ctx.createGain()
      gain.gain.value = 1.1

      src.connect(filter).connect(gain).connect(this.master)
      src.start()
      this.activeNodes.push(src, filter, gain)

      const crackleBuf = this.createNoiseBuffer(ctx, 'pink', 0.08)
      const crackle = () => {
        if (this.kind !== 'hearth' || !this.ctx || !this.master) return
        const now = this.ctx.currentTime
        const burst = this.ctx.createBufferSource()
        burst.buffer = crackleBuf
        const bp = this.ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.value = 1600 + Math.random() * 2400
        bp.Q.value = 3.2
        const g = this.ctx.createGain()
        g.gain.setValueAtTime(0.0001, now)
        g.gain.linearRampToValueAtTime(0.14 + Math.random() * 0.16, now + 0.004)
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035)
        burst.connect(bp).connect(g).connect(this.master)
        burst.start(now)
        burst.stop(now + 0.045)
        this.timers.push(window.setTimeout(crackle, 260 + Math.random() * 1450))
      }
      this.timers.push(window.setTimeout(crackle, 400))
    } else if (next === 'breeze') {
      // Angin malam tenang dengan modulasi frekuensi perlahan.
      const src = ctx.createBufferSource()
      src.buffer = this.createNoiseBuffer(ctx, 'pink', 6)
      src.loop = true

      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 420
      bp.Q.value = 1.6

      const lfo = ctx.createOscillator()
      lfo.type = 'sine'
      lfo.frequency.value = 0.11

      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 190

      lfo.connect(lfoGain).connect(bp.frequency)
      const gain = ctx.createGain()
      gain.gain.value = 0.9

      src.connect(bp).connect(gain).connect(this.master)
      src.start()
      lfo.start()
      this.activeNodes.push(src, bp, lfo, lfoGain, gain)
    }

    this.master.gain.setTargetAtTime(this.volume * 0.55, ctx.currentTime, 0.35)
  }

  // Suara gesekan kertas lembut saat membalik halaman.
  playPageFlip() {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const len = Math.floor(ctx.sampleRate * 0.095)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI)
      data[i] = (Math.random() * 2 - 1) * env * 0.32
    }
    const src = ctx.createBufferSource()
    src.buffer = buf

    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(1100, now)
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.085)
    bp.Q.value = 1.4

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.22, now + 0.022)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.092)

    src.connect(bp).connect(g).connect(ctx.destination)
    src.start(now)
    src.stop(now + 0.095)
  }

  dispose() {
    this.kind = 'off'
    this.stopSources()
    if (this.ctx) {
      void this.ctx.close().catch(() => {})
      this.ctx = null
      this.master = null
    }
  }
}

let singleton: AmbientEngine | null = null

export function getAmbientEngine(): AmbientEngine {
  if (!singleton) singleton = new AmbientEngine()
  return singleton
}
