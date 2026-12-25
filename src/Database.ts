
import { Codec, CodecFramework } from "./Codec";

export namespace Database {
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

  export namespace JSONEncoder {
    export function encodeIntoSlots(
      obj: Record<string, string>,
    ): string[] {
      return splitByLength(JSON.stringify(obj), SLOT_LENGTH);
    }

    export const ParserMetadataConfig: Codec.EncodingConfig = {
      type: "object",
      properties: {
        slotsUsed: {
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

    function encodeMetadata(
      slotsUsed: number,
      warnDidntSave: boolean,
    ): string {
      return CodecFramework.encode(
        {
          slotsUsed,
          warnDidntSave: warnDidntSave ? 1 : 0,
        },
        ParserMetadataConfig,
      );
    }

    /**
     * undefined = likely a new player
     * false = loading error
     */
    export function loadSlots(
      slotGetter: (slot: number) => string | undefined,
    ):
      | { warning: boolean; slotsUsed: number; obj: Record<string, string> }
      | false
      | undefined {
      try {
        const metadata = slotGetter(0);

        if (typeof metadata === "undefined")
          return;

        const pMetadata = CodecFramework.decode(
          metadata,
          ParserMetadataConfig,
        ) as {
          slotsUsed: number;
          warnDidntSave: number;
        };

        const slots = pMetadata.slotsUsed;
        const warning = pMetadata.warnDidntSave;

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
          slotsUsed: slots,
          obj,
        };
      } catch {
        return false;
      }
    }

    /** Returns false if saving failed. */
    export function saveSlots(
      obj: Record<string, string>,
      slotSetter: (slot: number, data: string) => void,
      slotsUsedBefore: number,
    ): false | void {
      try {
        const encoded = encodeIntoSlots(obj);

        if (encoded.length > MAX_SLOTS) {
          slotSetter(
            0,
            encodeMetadata(slotsUsedBefore, true),
          );
          return false;
        }

        // Mark the save as potentially incomplete.
        slotSetter(
          0,
          encodeMetadata(slotsUsedBefore, true),
        );

        // Write all data chunks.
        for (let i = 0; i < encoded.length; i++) {
          slotSetter(i + 1, encoded[i]);
        }

        // Commit metadata only after all chunks were written.
        slotSetter(
          0,
          encodeMetadata(encoded.length, false),
        );
      } catch {
        return false;
      }
    }
  }

  export namespace MoonstoneDB {
    const Data: Record<string, Record<string, string>> = {};
    const SlotsUsed: Record<string, number> = {};

    export function get(
      myId: string,
      key: string,
    ): string | undefined {
      return Data[myId]?.[key];
    }

    export function set(
      myId: string,
      key: string,
      value: string,
    ): void {
      const playerData = Data[myId];

      if (!playerData)
        throw new Error("Player database has not been initialized");

      playerData[key] = value;
    }

    export const onPlayerLeave = (myId: string) => {
      const playerData = Data[myId];

      if (!playerData)
        return;

      JSONEncoder.saveSlots(
        playerData,
        (slot, string) =>
          api.setMoonstoneChestItemSlot(
            myId,
            slot,
            "Dirt",
            1,
            { customDescription: string },
          ),
        SlotsUsed[myId] ?? 0,
      );

      delete Data[myId];
      delete SlotsUsed[myId];
    };

    export const onPlayerAttemptOpenChest = (myId: string) => {
      return "preventOpen";
    };

    export const onPlayerJoin = (myId: string) => {
      const loaded = JSONEncoder.loadSlots((slot) => {
        return api.getMoonstoneChestItemSlot(myId, slot)
          .attributes.customDescription;
      });

      if (loaded === false) {
        api.kickPlayer(
          myId,
          "Uh oh! We failed to load your database.",
        );
        return;
      }

      Data[myId] = loaded?.obj ?? Object.create(null);
      SlotsUsed[myId] = loaded?.slotsUsed ?? 0;

      if (loaded?.warning) {
        api.addUiRequestPopup(
          myId,
          `Uh oh!
The last time you saved your database, we couldn't save properly!
This might be because your database is getting full (maximum approximately 66,500 characters).`,
        );
      }
    };
  }
}
