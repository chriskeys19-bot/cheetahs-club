import { createContext, useContext } from 'react'
import type { GuardianOverview, Ward } from '../lib/guardianStore.ts'

export type ViewingValue = {
  ready: boolean
  unavailable: boolean
  subjectId: string | null
  subjectName: string | null
  teamIds: string[]
  viewingChild: boolean
  selfIsPlayer: boolean
  wards: Ward[]
  overview: GuardianOverview | null
  /** Whole-club schedules and announcements, instead of one side. */
  clubWide: boolean
  /** Players and parents can flip this. Club members are always club-wide. */
  showClubSwitch: boolean
  supporter: boolean
  setSubjectId: (id: string) => void
  setClubWide: (clubWide: boolean) => void
  reload: () => void
}

export const ViewingContext = createContext<ViewingValue | null>(null)

export function useViewing(): ViewingValue {
  const value = useContext(ViewingContext)
  if (!value) {
    return {
      ready: true,
      unavailable: true,
      subjectId: null,
      subjectName: null,
      teamIds: [],
      viewingChild: false,
      selfIsPlayer: true,
      wards: [],
      overview: null,
      clubWide: false,
      showClubSwitch: false,
      supporter: false,
      setSubjectId: () => {},
      setClubWide: () => {},
      reload: () => {},
    }
  }
  return value
}
