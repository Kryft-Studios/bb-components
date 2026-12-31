
import { CallbackRegistry } from "./CallbackRegistry";
import { Codec, CodecFramework } from "./Codec";
import { JICTreeCheck } from "./JustInCase";

/** Per-player string storage backed by encoded Moonstone Chest slots. */
export namespace zDatabase {
  const MAX_SLOTS = 35;
  const SLOT_LENGTH = 1900;

  function splitByLength(str: string, maxLength: number): string[] {
    if (!Number.isSafeInteger(maxLength) || maxLength <= 0)
      throw new Error("Invalid maximum length");

    const result: string[] = [];

    for (let i = 0; i < str.length; i += maxLength)
      result.push(str.slice(i, i + maxLength));

    return result;
  }

  /** Encodes, decodes, and persists string records across chest slots. */
  export namespace JSONEncoder {
    /** Splits a record's JSON representation into storage-sized strings. */
    export function encodeIntoSlots(
      obj: Record<string, string>,
    ): string[] {
      return splitByLength(JSON.stringify(obj), SLOT_LENGTH);
    }

    /** Codec shape for the storage metadata written in slot zero. */
    export const ParserMetaDataConfig: Codec.EncodingConfig = {
      type: "object",
      properties: {
        zSlotsUsed: {
          type: "number",
          signed: false,
          length: {
            type: CodecFramework.LENGTH_ENUM.RANGED,
            range: [0, 35],
          },
        },
        warnDidntSave: {
          type: "number",
          length: {
            type: CodecFramework.LENGTH_ENUM.RANGED,
            range: [0, 1],
          },
        },
      },
    };

    function encodeMetazData(
      zSlotsUsed: number,
      warnDidntSave: boolean,
    ): string {
      return CodecFramework.encode(
        {
          zSlotsUsed,
          warnDidntSave: warnDidntSave ? 1 : 0,
        },
        ParserMetaDataConfig,
      );
    }

    /**
     * Loads a record from slot data.
     * @returns `undefined` when slot zero is empty (usually a new player),
     * `false` when stored data is invalid, or the decoded record and metadata.
     */
    export function loadSlots(
      slotGetter: (slot: number) => string | undefined,
    ):
      | { warning: boolean; zSlotsUsed: number; obj: Record<string, string> }
      | false
      | undefined {
      try {
        const metazData = slotGetter(0);

        if (typeof metazData === "undefined")
          return;

        const pMetazData = CodecFramework.decode(
          metazData,
          ParserMetaDataConfig,
        ) as {
          zSlotsUsed: number;
          warnDidntSave: number;
        };

        const slots = pMetazData.zSlotsUsed;
        const warning = pMetazData.warnDidntSave;

        if (
          !Number.isInteger(slots) ||
          slots < 0 ||
          slots > MAX_SLOTS ||
          (warning !== 0 && warning !== 1)
        ) {
          return false;
        }

        let collected = "";

        for (let i = 0; i < slots; i++) {
          const chunk = slotGetter(i + 1);

          if (typeof chunk !== "string")
            return false;

          collected += chunk;
        }

        const parsed: unknown = JSON.parse(collected);

        if (
          !parsed ||
          typeof parsed !== "object" ||
          Array.isArray(parsed)
        ) {
          return false;
        }

        const obj: Record<string, string> = Object.create(null);

        for (const key of Object.keys(parsed)) {
          const value = (parsed as Record<string, unknown>)[key];

          if (typeof value !== "string")
            return false;

          obj[key] = value;
        }

        return {
          warning: warning === 1,
          zSlotsUsed: slots,
          obj,
        };
      } catch {
        return false;
      }
    }

    /**
     * Saves a record as slot-sized strings and commits metadata last.
     * @returns `false` if encoding or writing fails; otherwise `void`.
     */
    export function saveSlots(
      obj: Record<string, string>,
      slotSetter: (slot: number, zData: string) => void,
      zSlotsUsedBefore: number,
    ): false | void {
      try {
        const encoded = encodeIntoSlots(obj);

        if (encoded.length > MAX_SLOTS) {
          slotSetter(
            0,
            encodeMetazData(zSlotsUsedBefore, true),
          );
          return false;
        }

        // Mark the save as potentially incomplete.
        slotSetter(
          0,
          encodeMetazData(zSlotsUsedBefore, true),
        );

        // Write all zData chunks.
        for (let i = 0; i < encoded.length; i++) {
          slotSetter(i + 1, encoded[i]);
        }

        // Commit metazData only after all chunks were written.
        slotSetter(
          0,
          encodeMetazData(encoded.length, false),
        );
      } catch {
        return false;
      }
    }
  }

  /** Moonstone Chest-backed per-player key/value storage. */
  export namespace MoonstoneDB {
    const zData: Record<string, Record<string, string>> = {};
    const zSlotsUsed: Record<string, number> = {};

    /** Returns the stored string, or `undefined` when the key is absent. */
    export function get(
      myId: string,
      key: string,
    ): string | undefined {
      return zData[myId]?.[key];
    }

    /** Stores a string for an initialized player. */
    export function set(
      myId: string,
      key: string,
      value: string,
    ): void {
      const playerzData = zData[myId];

      if (!playerzData)
        throw new Error("Player zDatabase has not been initialized");

      playerzData[key] = value;
    }

    /** Saves the player's cache to chest slots and releases in-memory state. */
    export const onPlayerLeave = (myId: string) => {
      const playerzData = zData[myId];

      if (!playerzData)
        return;

      JSONEncoder.saveSlots(
        playerzData,
        (slot, string) =>
          api.setMoonstoneChestItemSlot(
            myId,
            slot,
            "Dirt",
            1,
            { customDescription: string },
          ),
        zSlotsUsed[myId] ?? 0,
      );

      delete zData[myId];
      delete zSlotsUsed[myId];
    };

    /** Loads the player's chest data into the in-memory cache. */
    export const onPlayerJoin = (myId: string) => {
      const loaded = JSONEncoder.loadSlots((slot) => {
        return api.getMoonstoneChestItemSlot(myId, slot)
          .attributes.customDescription;
      });

      if (loaded === false) {
        api.kickPlayer(
          myId,
          "Uh oh! We failed to load your zDatabase.",
        );
        return;
      }

      zData[myId] = loaded?.obj ?? Object.create(null);
      zSlotsUsed[myId] = loaded?.zSlotsUsed ?? 0;

      if (loaded?.warning) {
        api.addUiRequestPopup(
          myId,
          `Uh oh!
The last time you saved your zDatabase, we couldn't save properly!
This might be because your zDatabase is getting full (maximum approximately 66,500 characters).`,
        );
      }
    };
    export function plug(cr: CallbackRegistry){
      cr.add("onPlayerJoin", onPlayerJoin)
      cr.add("onPlayerLeave", onPlayerLeave);
    }
  }
}
