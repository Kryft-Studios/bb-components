import { PlayerId } from "bloxd-types";
import { Logger } from "./Logger";
import { nundef } from "./_helpers";
import { CustomTextStyling } from "bloxd-types";
import { HeaderChip } from "bloxd-types";
import { CustomButtonType } from "bloxd-types";
import { InbuiltEffectInfo } from "bloxd-types";
import { _TypeOf } from "bloxd-types";
import { TextWithDisplayOptions } from "bloxd-types";
import { CallbackRegistry } from "./CallbackRegistry";

/**
 * Manages per-player collections and batches changes into Bloxd client options.
 * Initialize and remove player state with the lifecycle hooks, and call
 * {@link tick} once per game tick to flush dirty collections.
 */
export namespace UIUnited {
  const eas = new Set<string>();
  const eaMap: Record<string, ElementArray<any>> = {};
  const dirtTracker: Record<string, Set<string>> = {};
  const EA_FAIL = Symbol();
  /**
   * An ID-addressable collection whose mutations are flushed through a joiner.
   * Use the predefined collections below or construct a collection for a
   * custom element type.
   */
  export class ElementArray<Element> {
    constructor(
      public joiner: (
        myId: string,
        els: Element[],
        prevEls?: Element[],
      ) => void,
      public name: string,
      public elementMiddleman?: (
        myId: string,
        el: Element,
        els: Element[],
        idMap: Record<string, number>,
      ) => Element | typeof EA_FAIL,
    ) {
      if (eas.has(name)) {
        return eaMap[name];
      } else {
        eas.add(name);
        eaMap[name] = this;
      }
    }
    zData: Record<PlayerId, Element[]> = {};
    zPreviousDataTracker: Record<PlayerId, Element[]> = {};
    zIdMap: Record<PlayerId, Record<string, number>> = {};
    zReverseMap: Record<PlayerId, Record<number, string>> = {};

    flush(myId: string) {
      this.joiner(myId, this.zData[myId], this.zPreviousDataTracker[myId]);
      this.zPreviousDataTracker[myId] = this.zData[myId].slice();
    }
    deletePlayer(myId: string) {
      delete this.zData[myId];
      delete this.zIdMap[myId];
      delete this.zReverseMap[myId];
      delete this.zPreviousDataTracker[myId];
    }
    initPlayer(myId: string) {
      const hadAlreadyInit = myId in this.zData;
      this.zData[myId] = [];
      this.zIdMap[myId] = {};
      this.zReverseMap[myId] = {};
      if (hadAlreadyInit) {
        Logger.warn(
          "At @kryft/bb-components.UIUnited.ElementArray.initPlayer: Player was already init-ed; This call has put the state back to empty.",
        );
        this.flush(myId);
      }
    }
    checkNAvail(myId: string, name: string) {
      const res = !(myId in this.zData);
      if (res) this.nAvailWarn(myId, name);
      return res;
    }
    nAvailWarn(myId: string, name: string) {
      Logger.warn(
        `At @kryft/bb-components.UIUnited.ElementArray.${name}: ${api.getEntityName(myId)} hasn't initialized.`,
      );
    }
    dirty(myId: string) {
      dirtTracker[myId].add(this.name);
    }
    removeInd(myId: string, ind: number) {
      const arr = this.zData[myId];
      if (!arr || ind < 0 || ind >= arr.length) return;

      arr.splice(ind, 1);

      const idMap = this.zIdMap[myId];
      const reverseMap = this.zReverseMap[myId];

      const removedId = reverseMap[ind];
      delete reverseMap[ind];
      delete idMap[removedId];

      for (let i = ind; i < arr.length; i++) {
        const id = reverseMap[i + 1];
        reverseMap[i] = id;
        idMap[id] = i;
        delete reverseMap[i + 1];
      }
      this.dirty(myId);
    }
    /** Inserts an element at an index; the index is clamped to valid bounds. */
    insert(myId: string, ind: number, id: string, element: Element) {
      if (this.checkNAvail(myId, "insert")) return;

      const arr = this.zData[myId];
      const idMap = this.zIdMap[myId];
      const reverseMap = this.zReverseMap[myId];

      if (id in idMap) {
        Logger.warn(
          `At @kryft/bb-components.UIUnited.ElementArray.insertAtInd: ID "${id}" already exists.`,
        );
        return;
      }

      ind = Math.max(0, Math.min(ind, arr.length));

      const el = this.zGetEl(myId, element);
      if (el === EA_FAIL) return;
      arr.splice(ind, 0, el);

      for (let i = arr.length - 1; i > ind; i--) {
        const shiftedId = reverseMap[i - 1];
        reverseMap[i] = shiftedId;
        idMap[shiftedId] = i;
      }

      idMap[id] = ind;
      reverseMap[ind] = id;
      this.dirty(myId);
    }
    /** Removes the element with this ID, if present. */
    remove(myId: string, id: string) {
      if (this.checkNAvail(myId, "remove")) return;

      const ind = this.zIdMap[myId][id];
      if (ind === undefined) return;

      this.removeInd(myId, ind);
    }
    zGetEl(myId: string, element: Element) {
      return nundef(this.elementMiddleman)
        ? this.elementMiddleman(
            myId,
            element,
            this.zData[myId],
            this.zIdMap[myId],
          )
        : element;
    }
    /** Appends an element with a new ID; an existing ID is rejected. */
    append(myId: string, id: string, element: Element) {
      if (this.checkNAvail(myId, "append")) return;
      const el = this.zGetEl(myId, element);
      if (el === EA_FAIL) return;
      if (id in this.zIdMap) {
        Logger.warn(
          `At @kryft/bb-components.UIUnited.ElementArray.insertAtInd: ID "${id}" already exists.`,
        );
        return;
      }
      this.zIdMap[myId][id] = this.zData[myId].push(el) - 1;
      this.zReverseMap[myId][this.zIdMap[myId][id]] = id;
      this.dirty(myId);
    }
    /** Replaces an element by ID, appending it if the ID is new. */
    set(myId: string, id: string, element: Element) {
      if (this.checkNAvail(myId, "set")) return;

      const ind = this.zIdMap[myId][id];

      if (ind === undefined) {
        this.append(myId, id, element);
        return;
      }

      const el = this.zGetEl(myId, element);
      if (el === EA_FAIL) return;

      this.zData[myId][ind] = el;
      this.dirty(myId);
    }
    /** Inserts or replaces an element at the beginning of the collection. */
    unshift(myId: string, id: string, element: Element) {
      this.insert(myId, 0, id, element);
    }
    /** Returns the element stored under this ID, if any. */
    get(myId: string, id: string) {
      return this.zData[myId][this.zIdMap[myId][id]];
    }
  }
  /** Element forms accepted by text-oriented collections. */
  export type CTSElement =
    | CustomTextStyling[number]
    | string
    | CustomTextStyling
    | string[]
    | TextWithDisplayOptions;
  function zNormaliseElement(myId: string, els: CTSElement): CustomTextStyling {
    if (typeof els === "string") {
      return [els];
    } else {
      // IS AN OBJ
      if (Array.isArray(els)) {
        return els;
      } else if ("content" in els) {
        return typeof els.content === "string" ? [els.content] : els.content;
      } else {
        return [els];
      }
    }
  }
  function zCTSJoiner(
    setter: (
      myId: string,
      text: CustomTextStyling | TextWithDisplayOptions,
    ) => void,
    seperator = "\n",
  ) {
    return function (myId: string, els: CTSElement[]) {
      if (
        els.length === 1 &&
        typeof els[0] === "object" &&
        !Array.isArray(els[0]) &&
        "content" in els[0]
      ) {
        setter(myId, els[0]);
        return;
      }
      const result = els.flatMap((a) => [
        ...zNormaliseElement(myId, a),
        seperator,
      ]);
      result.pop();
      setter(myId, result);
    };
  }
  /** Batched text collection rendered in the upper middle of the HUD. */
  export const MiddleTextUpper = new ElementArray<CTSElement>(
    zCTSJoiner(function (
      myId: string,
      cts: CustomTextStyling | string | TextWithDisplayOptions,
    ) {
      api.setClientOption(myId, "middleTextUpper", cts);
    }),
    "MiddleTextUpper",
  );
  /** Batched text collection rendered in the lower middle of the HUD. */
  export const MiddleTextLower = new ElementArray<CTSElement>(
    zCTSJoiner(function (
      myId: string,
      cts: CustomTextStyling | string | TextWithDisplayOptions,
    ) {
      api.setClientOption(myId, "middleTextLower", cts);
    }),
    "MiddleTextLower",
  );
  /** Batched text collection rendered at the top middle of the HUD. */
  export const MiddleTextTop = new ElementArray<CTSElement>(
    zCTSJoiner(function (
      myId: string,
      cts: CustomTextStyling | string | TextWithDisplayOptions,
    ) {
      api.setClientOption(myId, "middleTextTop", cts);
    }),
    "MiddleTextTop",
  );
  /** Batched text collection rendered by the crosshair. */
  export const CrosshairText = new ElementArray<CTSElement>(
    zCTSJoiner(function (
      myId: string,
      cts: CustomTextStyling | string | TextWithDisplayOptions,
    ) {
      const content =
        typeof cts === "object" && "content" in cts ? cts.content : cts;
      api.setClientOption(myId, "crosshairText", content);
    }),
    "CrosshairText",
  );
  /** Batched rich text collection rendered in the right information area. */
  export const RightInfoText = new ElementArray<CTSElement>(
    zCTSJoiner(function (
      myId: string,
      cts: CustomTextStyling | string | TextWithDisplayOptions,
    ) {
      const content =
        typeof cts === "object" && "content" in cts ? cts.content : cts;
      api.setClientOption(myId, "RightInfoText", content);
    }),
    "RightInfoText",
  );
  /** Batched speaker-name text shown in Bloxd's dialogue panel. */
  export const DialogueText = new ElementArray<CTSElement>(
    zCTSJoiner(function (
      myId: string,
      cts: CustomTextStyling | string | TextWithDisplayOptions,
    ) {
      if (typeof cts !== "string" && "content" in cts) cts = cts.content;
      if (typeof cts !== "string" && cts.length <= 0) {
        api.setClientOption(myId, "dialogue", null);
        return;
      }
      api.setClientOption(myId, "dialogue", { speakerName: cts, line: "" });
    }),
    "DialogueText",
  );
  /** Batched header chips displayed in the HUD header. */
  export const HeaderChips = new ElementArray<HeaderChip>(function (myId, els) {
    api.setClientOption(myId, "headerChips", els);
  }, "HeaderChips");
  /** Batched custom interaction buttons. Element IDs must be unique per player. */
  export const CustomButtons = new ElementArray<CustomButtonType>(
    function (myId, els) {
      api.setClientOption(myId, "customButtons", els);
    },
    "CustomButtons",
    function (myId, el, els, lkp) {
      if (el.id in lkp) return EA_FAIL;
      return el;
    },
  );
  /** An effect to keep applied while it remains in {@link PermanentEffects}. */
  export type PermanentEffectInfo = {
    name: string;
    effectInfo: Partial<InbuiltEffectInfo> & {
      icon?: string;
      displayName?: string;
    };
  };
  /** Reconciles a player's active permanent effects as the collection changes. */
  export const PermanentEffects = new ElementArray<PermanentEffectInfo>(
    function (myId, els, prevEls) {
      for (const prevEffect of prevEls ?? []) {
        api.removeEffect(myId, prevEffect.name);
      }
      for (const newEl of els) {
        api.applyEffect(myId, newEl.name, null, newEl.effectInfo);
      }
    },
    "PermanentEffects",
    function (myId, el, els, idMap) {
      return !els.some((a) => a.name === el.name) ? el : EA_FAIL;
    },
  );
  /** Player-specific chat channel list. */
  export const ChatChannels = new ElementArray<{
    channelName: string;
    elementContent: string | CustomTextStyling;
    elementBgColor: string;
  }>(function (myId, el) {
    api.setClientOption(myId, "chatChannels", el);
  }, "ChatChannels");

  /** Initializes all registered element collections for a player. */
  export const onPlayerJoin = (myId: string) => {
    dirtTracker[myId] = new Set();
    for (const a of eas) {
      eaMap[a].initPlayer(myId);
    }
  };

  /** Releases all collection state for a player. */
  export const onPlayerLeave = (myId: string) => {
    delete dirtTracker[myId];
    for (const a of eas) {
      eaMap[a].deletePlayer(myId);
    }
  };

  /** Flushes dirty collections for players currently in the game. */
  export const tick = () => {
    for (const myId of api.getPlayerIds()) {
      if (!(myId in dirtTracker)) continue;
      for (const dirt of dirtTracker[myId]) {
        eaMap[dirt].flush(myId);
      }
      dirtTracker[myId].clear();
    }
  };

  export function plug(cr: CallbackRegistry) {
    cr.add("onPlayerJoin", onPlayerJoin);
    cr.add("onPlayerLeave", onPlayerLeave);
    cr.add("tick", tick);
  }
}
