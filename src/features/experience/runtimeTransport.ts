import {
  fetchRuntimeComponentDocument,
  fetchRuntimeExperienceCatalog,
  previewRuntimeExperience,
} from '../../data/client'
import type { RuntimeCatalogTransports } from './runtimeCatalog'

/** Authenticated server transport used by the runtime experience host. */
export const webRuntimeTransports: RuntimeCatalogTransports = {
  fetchCatalog: fetchRuntimeExperienceCatalog,
  preview: previewRuntimeExperience,
  fetchDocument: fetchRuntimeComponentDocument,
}
