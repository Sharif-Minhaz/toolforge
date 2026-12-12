import type { CatalogueData } from "./catalogue";
import data from "../generated/catalogue.json";

/** The generated catalogue, typed. Kept apart from `vscode` so tests can import it. */
export const CATALOGUE: CatalogueData = data as unknown as CatalogueData;
