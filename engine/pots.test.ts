import { describe, expect, it } from 'vitest'
import { buildPots, distributePot } from './pots.js'

describe('Side Pots & Odd Chip Distribution', () => {
  it('merges dead money from folded players without creating bogus extra side pots', () => {
    const pots = buildPots([
      { id: 'p1', committed: 100, folded: false },
      { id: 'p2', committed: 300, folded: false },
      { id: 'p3', committed: 300, folded: false },
      { id: 'p4', committed: 200, folded: true },
    ])

    expect(pots).toEqual([
      { name: '主池', amount: 400, eligible: ['p1', 'p2', 'p3'] },
      { name: '边池1', amount: 500, eligible: ['p2', 'p3'] },
    ])
  })

  it('builds multiple side pots across 4 distinct all-in levels plus folded small blind', () => {
    const pots = buildPots([
      { id: 'sb', committed: 10, folded: true },
      { id: 'p1', committed: 50, folded: false },
      { id: 'p2', committed: 150, folded: false },
      { id: 'p3', committed: 400, folded: false },
      { id: 'p4', committed: 400, folded: false },
    ])

    expect(pots).toEqual([
      { name: '主池', amount: 210, eligible: ['p1', 'p2', 'p3', 'p4'] },
      { name: '边池1', amount: 300, eligible: ['p2', 'p3', 'p4'] },
      { name: '边池2', amount: 500, eligible: ['p3', 'p4'] },
    ])
  })

  it('creates an uncontested side pot when a preflop caller folds postflop', () => {
    const pots = buildPots([
      { id: 'short', committed: 50, folded: false },
      { id: 'folder', committed: 200, folded: true },
      { id: 'deep', committed: 200, folded: false },
    ])

    expect(pots).toEqual([
      { name: '主池', amount: 150, eligible: ['short', 'deep'] },
      { name: '边池1', amount: 300, eligible: ['deep'] },
    ])
  })

  it('distributes odd chips +1 clockwise starting from left of dealer', () => {
    // Dealer is d; clockwise order from left of dealer is [p1, p2, p3, d]
    const order = ['p1', 'p2', 'p3', 'd']

    // 1 odd chip between d and p2 -> p2 is earlier left of dealer
    expect(distributePot(101, ['d', 'p2'], order)).toEqual([
      { id: 'p2', amount: 51 },
      { id: 'd', amount: 50 },
    ])

    // 2 odd chips among 3 winners [d, p1, p3] -> p1 (+1), p3 (+1), d (+0)
    expect(distributePot(101, ['d', 'p1', 'p3'], order)).toEqual([
      { id: 'p1', amount: 34 },
      { id: 'p3', amount: 34 },
      { id: 'd', amount: 33 },
    ])

    // Heads-up: dealer=sb, left of dealer is bb -> bb gets the odd chip
    expect(distributePot(25, ['sb', 'bb'], ['bb', 'sb'])).toEqual([
      { id: 'bb', amount: 13 },
      { id: 'sb', amount: 12 },
    ])
  })
})
