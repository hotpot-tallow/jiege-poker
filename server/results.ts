import { DatabaseSync } from 'node:sqlite'

export interface HandResult {
  roomInstance: string
  room: string
  handNo: number
  finishedAt: number
  pot: number
  players: {
    id: string
    name: string
    seat: number
    startingStack: number
    stack: number
    awarded: number
  }[]
}

export function openResults(path: string) {
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      PRAGMA busy_timeout = 0;
      CREATE TABLE IF NOT EXISTS hand_results (
        room_instance TEXT NOT NULL,
        room TEXT NOT NULL,
        hand_no INTEGER NOT NULL,
        finished_at INTEGER NOT NULL,
        pot INTEGER NOT NULL,
        players_json TEXT NOT NULL,
        PRIMARY KEY (room_instance, hand_no)
      ) STRICT;
    `)
    const insert = db.prepare(`
      INSERT INTO hand_results (room_instance, room, hand_no, finished_at, pot, players_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (room_instance, hand_no) DO NOTHING
    `)
    return {
      save(result: HandResult) {
        insert.run(result.roomInstance, result.room, result.handNo, result.finishedAt,
          result.pot, JSON.stringify(result.players))
      },
      close: () => db.close(),
    }
  } catch (error) {
    db.close()
    throw error
  }
}
