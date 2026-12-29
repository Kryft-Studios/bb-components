import { CustomTextStyling } from "bloxd-types";
import { StyledIcon } from "bloxd-types";
import { TextStyle } from "bloxd-types";

/**
 * Reserved API for rank-aware chat formatting.
 *
 * Chat behavior is not implemented yet; {@link initialize} currently does
 * nothing.
 */
export namespace ChatSystem {
  /** Style and optional icon/name metadata used to represent a rank. */
  export interface Rank {
    style?: TextStyle,
    icon?: StyledIcon,
    name?: string
  }
  let INITIALIZED = false;
  /** Chat-system options. These are not consumed until the system is implemented. */
  export interface Configuration {
    defaultRank?: Rank,
    showsFullNamesInChat?: string,
    assignableRanks?: Record<string, Rank[]>,
    specialRanks?: Record<string, Rank[]>
  }
  let cacheDefaultRank!: CustomTextStyling;
  /** Placeholder initializer; currently has no runtime effect. */
  export function initialize() {}
}