import { CustomTextStyling } from "bloxd-types";
import { StyledIcon } from "bloxd-types";
import { TextStyle } from "bloxd-types";

export namespace ChatSystem {
  export interface Rank {
    style?: TextStyle,
    icon?: StyledIcon,
    name?: string
  }
  let INITIALIZED = false;
  export interface Configuration {
    defaultRank?: Rank,
    showsFullNamesInChat?: string,
    assignableRanks?: Record<string, Rank[]>,
    specialRanks?: Record<string, Rank[]>
  }
  let cacheDefaultRank!: CustomTextStyling;
  export function initialize() {}
}