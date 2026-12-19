export interface PotContributor {
  id: string
  committed: number
  folded: boolean
}

export interface PotSlice {
  name: string
  amount: number
  eligible: string[]
}

function sameEligible(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

/**
 * Slices all player commitments into Main Pot and Side Pots.
 * Adjacent slices with identical eligible (non-folded) players are merged,
 * so folded players' dead money never creates bogus extra side pots.
 */
export function buildPots(players: readonly PotContributor[]): PotSlice[] {
  const levels = [...new Set(players.filter((p) => p.committed > 0).map((p) => p.committed))].sort(
    (a, b) => a - b,
  )

  const rawPots: { amount: number; eligible: string[] }[] = []
  let prev = 0

  for (const level of levels) {
    let sliceAmount = 0
    const eligible: string[] = []

    for (const p of players) {
      if (p.committed > prev) {
        sliceAmount += Math.min(p.committed, level) - prev
      }
      if (!p.folded && p.committed >= level) {
        eligible.push(p.id)
      }
    }

    prev = level
    if (sliceAmount <= 0) continue

    if (eligible.length === 0) {
      // Defensive fallback if dead money ever sat above all non-folded commitments
      if (rawPots.length > 0) {
        rawPots[rawPots.length - 1].amount += sliceAmount
      }
      continue
    }

    const last = rawPots[rawPots.length - 1]
    if (last && sameEligible(last.eligible, eligible)) {
      last.amount += sliceAmount
    } else {
      rawPots.push({ amount: sliceAmount, eligible })
    }
  }

  return rawPots.map((pot, idx) => ({
    name: idx === 0 ? '主池' : `边池${idx}`,
    amount: pot.amount,
    eligible: pot.eligible,
  }))
}

/**
 * Splits a pot evenly among tied winners.
 * Any remainder (odd chips) is distributed +1 per player clockwise starting
 * from the first seat to the left of the dealer button.
 */
export function distributePot(
  amount: number,
  winnerIds: readonly string[],
  orderFromLeftOfDealer: readonly string[],
): { id: string; amount: number }[] {
  if (winnerIds.length === 0) {
    throw new Error('底池分配缺少获胜玩家')
  }
  const winnerSet = new Set(winnerIds)
  const orderedWinners = orderFromLeftOfDealer.filter((id) => winnerSet.has(id))
  if (orderedWinners.length !== winnerSet.size) {
    throw new Error('底池获胜玩家不在座位列表中')
  }

  const count = orderedWinners.length
  const base = Math.floor(amount / count)
  const remainder = amount % count

  return orderedWinners.map((id, idx) => ({
    id,
    amount: base + (idx < remainder ? 1 : 0),
  }))
}
