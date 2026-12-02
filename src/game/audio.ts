class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainVal = 0.08,
    delay = 0
  ): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public jump(): void {
    const pitch = 0.92 + Math.random() * 0.16;
    this.tone(260 * pitch, 520 * pitch, 0.11, 'sine', 0.07);
  }

  public slash(): void {
    const pitch = 0.92 + Math.random() * 0.16;
    this.tone(360 * pitch, 140 * pitch, 0.09, 'sawtooth', 0.05);
  }

  public hit(crit = false): void {
    const pitch = 0.92 + Math.random() * 0.16;
    this.tone(crit ? 220 : 150 * pitch, 70, 0.1, 'square', crit ? 0.09 : 0.06);
    if (crit) this.tone(640, 880, 0.09, 'triangle', 0.07, 0.02);
  }

  public kill(): void {
    this.tone(280, 560, 0.12, 'triangle', 0.08);
    this.tone(560, 740, 0.14, 'sine', 0.06, 0.06);
  }

  public pickup(isGem = false): void {
    if (isGem) {
      this.tone(660, 990, 0.1, 'sine', 0.08);
      this.tone(990, 1320, 0.14, 'sine', 0.07, 0.06);
    } else {
      const pitch = 0.94 + Math.random() * 0.12;
      this.tone(720 * pitch, 1080 * pitch, 0.08, 'sine', 0.06);
    }
  }

  public portal(): void {
    this.tone(330, 880, 0.24, 'sine', 0.08);
    this.tone(440, 1120, 0.26, 'triangle', 0.06, 0.05);
  }

  public npc(): void {
    this.tone(520, 620, 0.07, 'sine', 0.05);
  }

  public hurt(): void {
    this.tone(170, 65, 0.18, 'sawtooth', 0.09);
  }

  public levelUp(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, idx) => {
      this.tone(n, n * 1.02, 0.16, 'triangle', 0.08, idx * 0.08);
    });
  }

  public dash(): void {
    this.tone(480, 180, 0.11, 'sine', 0.07);
    this.tone(620, 260, 0.09, 'triangle', 0.05, 0.02);
  }

  public ultimate(): void {
    this.tone(180, 720, 0.22, 'sawtooth', 0.08);
    this.tone(440, 880, 0.26, 'triangle', 0.08, 0.06);
    this.tone(660, 1180, 0.24, 'sine', 0.07, 0.12);
  }

  public craft(): void {
    this.tone(420, 420, 0.07, 'square', 0.06);
    this.tone(540, 540, 0.07, 'square', 0.06, 0.11);
    this.tone(760, 1040, 0.16, 'triangle', 0.08, 0.22);
  }

  public petFeed(): void {
    this.tone(580, 820, 0.1, 'sine', 0.06);
    this.tone(820, 1140, 0.12, 'triangle', 0.06, 0.07);
  }
}

export const sound = new SoundEngine();
