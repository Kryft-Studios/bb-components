import { StyledText } from "bloxd-types";
import { CustomTextStyling } from "bloxd-types";
import { UIUnited } from "./UIUnited";

export namespace DialogueFramework {
  export type StoppableResult =
    | {
        status: "ok";
      }
    | {
        status: "error";
        message: string;
      };
  export type DoneC<
    isStoppable extends boolean,
    OdParameters extends any[] = [],
  > = (
    myId: string,
    ...specialParams: OdParameters
  ) =>
    | (isStoppable extends true
        ? | {
              status: "error";
              message: string;
            }
          | {
              status: "ok";
              next?: Dialogue[];
            }
        : Dialogue[])
    | void;
  export interface LifecycleCallbacks<
    DoneC_isStoppable extends boolean,
    DoneC_OdParameters extends any[] = [],
  > {
    onDone?: DoneC<DoneC_isStoppable, DoneC_OdParameters>;
    onStart?(myId: string): StoppableResult;
  }
  export interface TypewriterCallbacks {
    onTypewrite(indexProcessedTill: number, currentText: string): void;
  }
  export type MessagePosition =
    "middleTextLower" | "middleTextTop" | "middleTextUpper" | "dialogue";
  type ZDialogueBase<
    Type extends string,
    Callbacks extends object,
    ifTypewritten extends object = {},
  > = {
    type: Type;
    text: string | CustomTextStyling;
    messagePosition?: MessagePosition;
  } & (
    | ({
        typewritten: true;
        callbacks: Callbacks & TypewriterCallbacks;
      } & ifTypewritten)
    | {
        typewritten?: false;
        callbacks: Callbacks;
      }
  );
  export type StaticDialogue = ZDialogueBase<
    "static",
    LifecycleCallbacks<false>
  > & {
    /** Default 2s. If text is typewritten, applies after typewritten + default is .5s. */
    time?: number;
  };
  interface ClickToSkip {
    clickToSkip?: boolean;
  }
  export type CTEDialogue = ZDialogueBase<
    "click-to-end",
    LifecycleCallbacks<true>,
    ClickToSkip
  >;
  type Max10<T> =
    | [T]
    | [T, T]
    | [T, T, T]
    | [T, T, T, T]
    | [T, T, T, T, T]
    | [T, T, T, T, T, T]
    | [T, T, T, T, T, T, T]
    | [T, T, T, T, T, T, T, T]
    | [T, T, T, T, T, T, T, T, T]
    | [T, T, T, T, T, T, T, T, T, T];
  export type OptionDialogue = ZDialogueBase<
    "options",
    LifecycleCallbacks<true, [optionIndexChosen: number, optionChosen: string]>,
    ClickToSkip
  > & {
    options: Max10<string>;
  };
  export type InputDialogue = ZDialogueBase<
    "input",
    LifecycleCallbacks<true, [input: string]>,
    ClickToSkip
  >;
  export type Dialogue =
    StaticDialogue | InputDialogue | CTEDialogue | OptionDialogue;
  export type Dialogues = Dialogue[];
  interface ZCMState_Errorable {
    hasError?: boolean;
    error?: string;
  }
  interface ZCMState_StaticTypewritten {
    type: "static";
    isWaitingTime?: boolean;
  }
  interface ZCMState_Input {
    type: "input";
    currentInput?: string;
  }
  interface ZCMState_Option {
    type: "options";
    currentOption?: number;
  }
  interface ZCMState_ClickToEnd {
    type: "click-to-end";
  }
  type ZCMState<Type extends Dialogue["type"] = Dialogue["type"]> =
    // i did this so "static" & "input" can select both and Dialogue["type" ] can select all
    (Type extends "static"
      ? ZCMState_StaticTypewritten
      : {} | Type extends "input"
        ? ZCMState_Input
        : {} | Type extends "click-to-end"
          ? ZCMState_ClickToEnd
          : {} | Type extends "options"
            ? ZCMState_Option
            : {}) &
      ZCMState_Errorable;
  type ZDialogue<Type extends Dialogue["type"]> = Type extends "static"
    ? StaticDialogue
    : { type: "none" } | Type extends "input"
      ? InputDialogue
      : { type: "none" } | Type extends "options"
        ? OptionDialogue
        : { type: "none" } | Type extends "click-to-end"
          ? CTEDialogue
          : { type: "none" };
  interface ZDialogueProcessor<
    Type extends Dialogue["type"] = Dialogue["type"],
  > {
    dialogue: ZDialogue<Type>;
    cmState: ZCMState<Type>;
  }
  interface ZDialoguesProcessor {
    onEnd?: PlayerCallback;
    dialogueProcessors: ZDialogueProcessor[];
  }
  interface ZQueue {
    processors: ZDialoguesProcessor[];
  }
  export const zQueue: Record<string, ZQueue> = {};
  /**
   * Converts normal CustomTextStyling to a Speaker-Name-Compatible CustomTextStyling.
   */
  export function convertCTSToSNCCTS(
    cts: CustomTextStyling | string,
  ): CustomTextStyling {
    if (typeof cts === "string") {
      return [{ str: cts, style: { color: "white" } }];
    } else {
      const result: CustomTextStyling = [];
      for (const a of cts) {
        if (typeof a === "string") {
          // 1 case: string
          result.push({ str: a, style: { color: "white" } });
        } else if (
          "str" in a ||
          "icon" in a ||
          "entityName" in a ||
          "action" in a
        ) {
          // 4 cases: StyledText, StyledIcon, EntityName, StyledKeyBinding
          const style = a.style ? { ...a.style } : {};
          const dupe = { ...a, style };
          if (!("color" in style) && !("colour" in style))
            style.color = "white";
          result.push(dupe);
        } else {
          // two cases: TranslatedText, ProgressBar
          result.push(a);
        }
      }
      return result;
    }
  }
  const zTypewriter_itoSym = {
    STRING: Symbol(),
    STROBJ: Symbol(),
  };
  const zTypeToIcon: Record<Dialogue["type"], string> = {
    "click-to-end": "fa-computer-mouse",
    static: "fa-message-lines",
    options: "fa-bars",
    input: "fa-comment-dots",
  };
  const zMessagePositionToNamespace: Record<
    MessagePosition,
    UIUnited.ElementArray<UIUnited.CTSElement>
  > = {
    dialogue: UIUnited.DialogueText,
    middleTextLower: UIUnited.MiddleTextLower,
    middleTextTop: UIUnited.MiddleTextTop,
    middleTextUpper: UIUnited.MiddleTextUpper,
  };
  function zClearUI(myId: string, dialogue: Dialogue) {
    zMessagePositionToNamespace[
      dialogue.messagePosition ?? "middleTextLower"
    ].remove(myId, "dfDialogue");
  }
  const SYM_NKILL = Symbol("Do not kill the dialogue.");
  type ZEndRecord = {
    [K in Dialogue["type"]]: (
      myId: string,
      dialogue: ZDialogueProcessor<K>,
    ) => Dialogues | void | typeof SYM_NKILL;
  };
  const End: ZEndRecord = {
    static(myId: string, dialogue) {},
    "click-to-end"() {},
    options() {},
    input() {},
  };
  function zSetCurrentError(myId: string, error: string) {
    const cmState = zQueue[myId].processors[0].dialogueProcessors[0].cmState;
    cmState.hasError = true;
    cmState.error = error;
  }
  const SYM_KILL = Symbol("Kill this dialogue.");
  type ZStartRecord = {
    [K in Dialogue["type"]]: (
      myId: string,
      dialogue: ZDialogueProcessor<K>,
    ) => ZDialogueProcessor<K> | typeof SYM_KILL;
  };
  const Start: ZStartRecord = {
    static(myId: string, dialogue) {
      return dialogue;
    },
    "click-to-end"(myId, dialogue) {
      return dialogue;
    },
    options(myId, dialogue) {
      return dialogue;
    },
    input(myId, dialogue) {
      return dialogue;
    },
  };
  function prepareOne<K extends Dialogue["type"]>(
    dialogue: ZDialogue<K>,
  ): ZDialogueProcessor<K> {
    return {
      dialogue,
      //@ts-ignore
      cmState: {
        hasError: false,
        error: "",
        type: dialogue.type,
      } as ZCMState<K>,
    };
  }
  function prepare(dialogues: Dialogues): ZDialogueProcessor[] {
    //@ts-ignore
    return dialogues.map(prepareOne);
  }
  type ZAnythingRecord = {
    [K in Dialogue["type"]]: (
      myId: string,
      dialogue: ZDialogueProcessor<K>,
    ) => void;
  };
  const UIUpdate: ZAnythingRecord = {
    "click-to-end"(myId, d) {},
    input(myId, d) {},
    options(myId, d) {},
    static(myId, d) {},
  };
  function zUpdateUI(myId: string) {
    const processors = zQueue[myId].processors;
    // make sure the clearer clearsUI
    if (processors.length <= 0) return;
    // you need no worry here, our clearer automatically removes the whole dialoguesProcessor if this is empty.
    const diag = processors[0].dialogueProcessors[0];
    if (diag.dialogue.type !== "none") UIUpdate[diag.dialogue.type](myId, diag);
  }
  function zBeginCurrentDialogue(myId: string) {
    const processors = zQueue[myId].processors;
    if (processors.length <= 0) return;

    const dialogue = processors[0].dialogueProcessors[0];

    if (!dialogue) return;

    if (dialogue.dialogue.type === "none") {
      zEndCurrentDialogue(myId);
      return;
    }

    const res = Start[dialogue.dialogue.type](myId, dialogue);

    if (res === SYM_KILL) {
      zEndCurrentDialogue(myId);
      return;
    }

    zUpdateUI(myId);
  }
  function zEndCurrentDialogue(myId: string) {
    const processors = zQueue[myId].processors;
    if (processors.length <= 0) return;
    const diag = processors[0].dialogueProcessors[0];
    let shouldUnshiftLaterOn = [];
    if (diag.dialogue.type !== "none") {
      const res = End[diag.dialogue.type](myId, diag);

      if (res === SYM_NKILL) {
        return;
      }

      if (res) {
        shouldUnshiftLaterOn = prepare(res);
      }

      zClearUI(myId, diag.dialogue);
    }
    processors[0].dialogueProcessors.shift();
    processors[0].dialogueProcessors.unshift(...shouldUnshiftLaterOn);
    if (processors[0].dialogueProcessors.length <= 0) {
      processors[0].onEnd(myId);
      processors.shift();
      if(processors.length <= 0) return;
    }
    zBeginCurrentDialogue(myId)
  }
  function* zTypewriter(cts: CustomTextStyling | string) {
    if (typeof cts === "string") {
      // STRING TYPEWRITTER, BASIC.
      const Ref = {
        value: "",
      };
      for (const char of cts) {
        Ref.value += char;
        yield Ref;
      }
    } else {
      // CustomTextStyling processor
      const Ref = {
        value: [] as CustomTextStyling,
      };
      for (let i = 0; i < cts.length; i++) {
        const el = cts[i];
        if (
          typeof el !== "string" &&
          (!("str" in el) || typeof el.str !== "string")
        ) {
          Ref.value.push(el);
          yield Ref;
        } else {
          const iteratesOver = typeof el === "object" ? (el.str as string) : el;
          if (iteratesOver.length === 0) continue;
          Ref.value.push({
            ...(typeof el === "object" ? el : {}),
            str: "",
          } as StyledText);

          const ind = Ref.value.length - 1;
          for (const char of iteratesOver) {
            (Ref.value[ind] as StyledText).str += char;
            yield Ref;
          }
        }
      }
    }
  }
}
