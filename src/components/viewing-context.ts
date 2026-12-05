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
  setSubjectId: (id: string) => void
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
      setSubjectId: () => {},
      reload: () => {},
    }
  }
  return value
}
