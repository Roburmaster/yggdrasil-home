import { createContext, useContext } from 'react'

export const CardTitle = createContext<string | undefined>(undefined)

/** The title the household gave the card, or the usual one. */
export const useCardTitle = (usual: string) => useContext(CardTitle) || usual
