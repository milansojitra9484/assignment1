import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import Decimal from 'decimal.js'
import App from '../App.jsx'
import { mockControl } from '../api/mockApi.js'

describe('Phase 0 smoke checks', () => {
    it('renders App with React Testing Library', () => {
      render(<App />)
    })

    it('rounds half-up accurately with decimal.js', () => {
      const roundHalfUp = (val) =>
        new Decimal(val).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()

      expect(roundHalfUp('1.005')).toBe(1.01)
      expect(roundHalfUp('8.325')).toBe(8.33)
    })

    it('resets mockApi state cleanly between tests', () => {
      expect(mockControl.getStock('ITM-0001')).toBe(20)
      mockControl.setStock('ITM-0001', 3)
      expect(mockControl.getStock('ITM-0001')).toBe(3)
    })

    it('starts the next test with fresh mockApi stock', () => {
      expect(mockControl.getStock('ITM-0001')).toBe(20)
    })
  })
