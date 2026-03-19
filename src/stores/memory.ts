import type { FlightRecord, FlightRecorderStore } from "../core/types.js";

export class InMemoryFlightRecorderStore implements FlightRecorderStore {
  private readonly records = new Map<string, FlightRecord>();

  async saveRecord(record: FlightRecord): Promise<void> {
    this.records.set(record.sessionId, record);
  }

  getRecord(sessionId: string): FlightRecord | undefined {
    return this.records.get(sessionId);
  }

  listRecords(): FlightRecord[] {
    return [...this.records.values()];
  }
}
