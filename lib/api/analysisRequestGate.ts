/** Prevent overlapping analyses and make responses stale when the request changes or is reset. */
export class AnalysisRequestGate {
  private generation = 0;
  private inFlightGeneration: number | null = null;

  begin(): number | null {
    if (this.inFlightGeneration !== null) return null;
    this.generation += 1;
    this.inFlightGeneration = this.generation;
    return this.generation;
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  isBusy(): boolean {
    return this.inFlightGeneration !== null;
  }

  /** Release the matching request even if it became stale while it was in flight. */
  finish(generation: number): boolean {
    if (this.inFlightGeneration !== generation) return false;
    this.inFlightGeneration = null;
    return true;
  }

  /** Mark an in-flight response stale but keep the gate busy until that request settles. */
  invalidate(): void {
    this.generation += 1;
  }

  /** Cancel the current generation and immediately allow a new request after a reset. */
  cancel(): void {
    this.generation += 1;
    this.inFlightGeneration = null;
  }
}
