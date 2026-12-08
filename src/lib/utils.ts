import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Join conditional class names, letting a later utility win a conflict. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}