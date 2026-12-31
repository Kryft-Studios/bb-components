import {
  CustomTextStyling,
  StyledText,
  TextWithDisplayOptions,
} from "bloxd-types";
import { Logger } from "./Logger";
import { UIUnited } from "./UIUnited";
import { JICTreeCheck } from "./JustInCase";
import { CallbackRegistry } from "./CallbackRegistry";

/**
 * Queues and renders per-player dialogue sequences.
 *
 * Forward the corresponding Bloxd join, leave, chat, button, click, and tick
 * callbacks to this namespace. Player join and leave also initialize and
 * clean up UIUnited's per-player collections.
 */
export namespace DialogueFramework {
  /** Callback outcome used by interactive dialogue to report validation errors. */
  export type StoppableResult =
    { status: "ok"; next?: Dialogue[] } | { status: "error"; message: string };

  /** Tuple form of an interactive callback result: error or success. */
  export type TakeBackResult = [0, string] | [1, ""];
  /** Convenience constructors for interactive callback outcomes. */
  export interface TakeBackHelper {
    error(message: string): [0, string];
    success(): [1, ""];
  }

  /** Lifecycle callback signature for a dialogue type. */
  export type DoneC<
    isStoppable extends boolean,
    OdParameters extends unknown[] = [],
  > = (
    myId: string,
    ...specialParams: OdParameters
  ) =>
    | (isStoppable extends true
        ? StoppableResult | TakeBackResult | Dialogue[] | void
        : Dialogue[] | void)
    | void;

  /** Start and completion callbacks associated with a dialogue message. */
  export interface LifecycleCallbacks<
    DoneC_isStoppable extends boolean,
    DoneC_OdParameters extends unknown[] = [],
  > {
    onDone?: DoneC<DoneC_isStoppable, DoneC_OdParameters>;
    onStart?(
      myId: string,
      helper?: TakeBackHelper,
    ): StoppableResult | TakeBackResult | void;
  }

  /** Callback invoked as typewritten content is revealed. */
  export interface TypewriterCallbacks {
    onTypewrite(
      indexProcessedTill: number,
      currentText: string | CustomTextStyling,
    ): void;
  }

  /** UI client option where a dialogue message is rendered. */
  export type MessagePosition =
    "middleTextLower" | "middleTextTop" | "middleTextUpper" | "dialogue";

  type ZText = string | CustomTextStyling | TextWithDisplayOptions;

  type ZDialogueBase<
    Type extends string,
    Callbacks extends object,
    ifTypewritten extends object = {},
  > = {
    type: Type;
    /** Message content as plain, custom-styled, or display-option text. */
    text: ZText;
    /** UI slot used for this message; defaults to `middleTextLower`. */
    messagePosition?: MessagePosition;
  } & (
    | ({
        /** Whether the content is revealed incrementally. */
        typewritten: true;
        callbacks: Callbacks & TypewriterCallbacks;
      } & ifTypewritten)
    | {
        typewritten?: false;
        callbacks: Callbacks;
      }
  );

  /** Dialogue message that completes after its configured tick duration. */
  export type StaticDialogue = ZDialogueBase<
    "static",
    LifecycleCallbacks<false>
  > & {
    /** Default 2 ticks. With typewriting, the default is 1 tick after completion. */
    time?: number;
  };

  interface ClickToSkip {
    clickToSkip?: boolean;
  }

  /** Message that remains until a player clicks to continue. */
  export type CTEDialogue = ZDialogueBase<
    "click-to-end",
    LifecycleCallbacks<true>
  > &
    ClickToSkip;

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

  /** Interactive message where a player chooses from up to ten options. */
  export type OptionDialogue = ZDialogueBase<
    "options",
    LifecycleCallbacks<true, [optionIndexChosen: number, optionChosen: string]>,
    ClickToSkip
  > & {
    options: Max10<string>;
  };

  /** Interactive message that accepts the player's chat input. */
  export type InputDialogue = ZDialogueBase<
    "input",
    LifecycleCallbacks<true, [input: string]>,
    ClickToSkip
  >;

  /** Any supported dialogue message variant. */
  export type Dialogue =
    StaticDialogue | InputDialogue | CTEDialogue | OptionDialogue;
  /** An ordered list of dialogue messages for one queued sequence. */
  export type Dialogues = Dialogue[];

  interface ZCMState_Errorable {
    hasError?: boolean;
    error?: string;
    hasBegun?: boolean;
  }

  interface ZCMState_StaticTypewritten extends ZCMState_Errorable {
    type: "static";
    isWaitingTime?: boolean;
    elapsed?: number;
  }

  interface ZCMState_Input extends ZCMState_Errorable {
    type: "input";
    currentInput?: string;
  }

  interface ZCMState_Option extends ZCMState_Errorable {
    type: "options";
    currentOption?: number;
  }

  interface ZCMState_ClickToEnd extends ZCMState_Errorable {
    type: "click-to-end";
  }

  type ZCMState<K extends Dialogue["type"] = Dialogue["type"]> =
    K extends "static"
      ? ZCMState_StaticTypewritten
      : K extends "input"
        ? ZCMState_Input
        : K extends "options"
          ? ZCMState_Option
          : ZCMState_ClickToEnd;

  type ZDialogue<K extends Dialogue["type"]> = Extract<Dialogue, { type: K }>;

  interface ZDialogueProcessor<K extends Dialogue["type"] = Dialogue["type"]> {
    dialogue: ZDialogue<K>;
    cmState: ZCMState<K>;
  }

  export interface ZDialoguesProcessor {
    onEnd?: (myId: string) => void;
    dialogueProcessors: ZDialogueProcessor[];
  }

  interface ZQueue {
    processors: ZDialoguesProcessor[];
  }

  export const zQueue: Record<string, ZQueue> = {};

  const zTakeBackHelper: TakeBackHelper = {
    error: (message: string): [0, string] => [0, message],
    success: (): [1, ""] => [1, ""],
  };

  export function convertCTSToSNCCTS(cts: ZText): CustomTextStyling {
    const source =
      typeof cts === "object" && "content" in cts ? cts.content : cts;
    if (typeof source === "string") {
      return [{ str: source, style: { color: "white" } }];
    }
    const result: CustomTextStyling = [];
    for (const item of source) {
      if (typeof item === "string") {
        result.push({ str: item, style: { color: "white" } });
      } else if (
        "str" in item ||
        "icon" in item ||
        "entityName" in item ||
        "action" in item
      ) {
        const style = item.style ? { ...item.style } : {};
        const dupe = { ...item, style };
        if (!("color" in style) && !("colour" in style)) {
          style.color = "white";
        }
        result.push(dupe);
      } else {
        result.push(item);
      }
    }
    return result;
  }

  const zTypewriter_itoSym = {
    STRING: Symbol(),
    STROBJ: Symbol(),
  };
  void zTypewriter_itoSym;

  const zTypeToIcon: Record<Dialogue["type"], string> = {
    "click-to-end": "fa-computer-mouse",
    static: "fa-message-lines",
    options: "fa-bars",
    input: "fa-comment-dots",
  };
  void zTypeToIcon;

  export const zMessagePositionToNamespace: Record<
    MessagePosition,
    UIUnited.ElementArray<UIUnited.CTSElement>
  > = {
    dialogue: UIUnited.DialogueText,
    middleTextLower: UIUnited.MiddleTextLower,
    middleTextTop: UIUnited.MiddleTextTop,
    middleTextUpper: UIUnited.MiddleTextUpper,
  };

  const SYM_KILL = Symbol("Kill this dialogue.");
  const SYM_NKILL = Symbol("Do not kill the dialogue.");
  const zPlayerInput: Record<string, string> = {};
  const zSelectedOption: Record<string, number> = {};
  const zTypewriters: Record<string, Generator<void, void, unknown>> = {};
  const zTypewriterProgress: Record<string, number> = {};

  function zHasCurrentProcessor(myId: string, context: string): boolean {
    if (!JICTreeCheck(context, zQueue, myId)) return false;
    const queue = zQueue[myId];
    if (!Array.isArray(queue.processors) || queue.processors.length === 0) {
      return false;
    }
    if (!JICTreeCheck(context, zQueue, myId, "processors", 0)) return false;
    const sequence = queue.processors[0];
    if (
      !Array.isArray(sequence.dialogueProcessors) ||
      sequence.dialogueProcessors.length === 0
    ) {
      return false;
    }
    return JICTreeCheck(
      context,
      zQueue,
      myId,
      "processors",
      0,
      "dialogueProcessors",
      0,
    );
  }

  function zGetText(
    text: ZText,
  ): string | CustomTextStyling | TextWithDisplayOptions {
    return typeof text === "object" && "content" in text ? text : text;
  }

  function zSetMessage(myId: string, dialogue: Dialogue, text: ZText | "") {
    const position = dialogue.messagePosition ?? "middleTextLower";
    const namespace = zMessagePositionToNamespace[position];
    if (text === "") {
      namespace.remove(myId, "dfDialogue");
      return;
    }
    if (position === "dialogue") {
      const content =
        typeof text === "object" && "content" in text ? text.content : text;
      namespace.set(
        myId,
        "dfDialogue",
        convertCTSToSNCCTS(content) as UIUnited.CTSElement,
      );
    } else {
      namespace.set(myId, "dfDialogue", zGetText(text) as UIUnited.CTSElement);
    }
  }

  function zClearUI(myId: string, dialogue: Dialogue) {
    zSetMessage(myId, dialogue, "");
  }

  function zCleanButtons(myId: string) {
    UIUnited.CustomButtons.remove(myId, "ok_im");
    UIUnited.CustomButtons.remove(myId, "ok_om");
    for (let i = 0; i < 10; i++) {
      UIUnited.CustomButtons.remove(myId, String(i));
    }
  }

  function zErrorInfo(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
  }

  function zRunCallback<T>(
    callback: (() => T) | undefined,
  ): { ok: true; result: T | undefined } | { ok: false; error: unknown } {
    if (!callback) return { ok: true, result: undefined };
    try {
      return { ok: true, result: callback() };
    } catch (error) {
      Logger.error(`[DialogueFramework] Callback error: ${zErrorInfo(error)}`);
      return { ok: false, error };
    }
  }

  function zResultKind(
    result: unknown,
  ):
    | { kind: "error"; message: string }
    | { kind: "success"; next: Dialogue[] }
    | { kind: "none" } {
    if (Array.isArray(result)) {
      if (result[0] === 0 && typeof result[1] === "string") {
        return { kind: "error", message: result[1] };
      }
      if (result[0] === 1) return { kind: "success", next: [] };
      if (
        typeof result[0] === "object" &&
        result[0] !== null &&
        "type" in result[0]
      ) {
        return { kind: "success", next: result as unknown as Dialogue[] };
      }
    }
    if (typeof result === "object" && result !== null) {
      if ("status" in result) {
        const r = result as StoppableResult;
        if (r.status === "error") return { kind: "error", message: r.message };
        return { kind: "success", next: r.next ?? [] };
      }
      if ("type" in result)
        return { kind: "success", next: [result as Dialogue] };
    }
    return { kind: "none" };
  }

  function zPrepareOne<K extends Dialogue["type"]>(
    dialogue: ZDialogue<K>,
  ): ZDialogueProcessor<K> {
    let cmState: ZCMState<K>;
    if (dialogue.type === "static") {
      cmState = {
        hasError: false,
        error: "",
        type: "static",
        isWaitingTime: !dialogue.typewritten,
        elapsed: 0,
      } as ZCMState<K>;
    } else {
      cmState = {
        hasError: false,
        error: "",
        type: dialogue.type,
      } as ZCMState<K>;
    }
    return { dialogue, cmState };
  }

  function zPrepare(dialogues: Dialogues): ZDialogueProcessor[] {
    return dialogues.map((dialogue) =>
      zPrepareOne(dialogue as ZDialogue<Dialogue["type"]>),
    );
  }

  /** Enqueues a sequence after the player's existing sequences. */
  export function conversation(
    myId: string,
    messages: Dialogues,
    onEnd?: (myId: string) => void,
  ) {
    if (!zQueue[myId]) zQueue[myId] = { processors: [] };
    zQueue[myId].processors.push({
      onEnd,
      dialogueProcessors: zPrepare(messages),
    });
  }

  /** Initializes dialogue and UI state for a joining player. */
  export function onPlayerJoin(myId: string) {
    zQueue[myId] = { processors: [] };
  }

  /** Clears queued dialogue, UI buttons, and input/typewriter state on leave. */
  export function onPlayerLeave(myId: string) {
    zCleanButtons(myId);
    delete zQueue[myId];
    delete zPlayerInput[myId];
    delete zSelectedOption[myId];
    delete zTypewriters[myId];
  }

  function zSetCurrentError(myId: string, error: string) {
    const dialogue = zQueue[myId]?.processors[0]?.dialogueProcessors[0];
    if (!dialogue) return;
    dialogue.cmState.hasError = true;
    dialogue.cmState.error = error;
  }

  function zTypewriter(cts: ZText): Generator<void, void, unknown> {
    const text =
      typeof cts === "object" && "content" in cts ? cts.content : cts;
    if (typeof text === "string") {
      let value = "";
      return (function* () {
        for (const char of text) {
          value += char;
          yield;
        }
      })();
    }

    const result: CustomTextStyling = [];
    return (function* () {
      for (let i = 0; i < text.length; i++) {
        const item = text[i];
        if (typeof item === "string") {
          const segment: StyledText = { str: "" };
          result.push(segment);
          for (const char of item) {
            segment.str += char;
            yield;
          }
        } else if ("str" in item && typeof item.str === "string") {
          const segment: StyledText = { ...item, str: "" };
          result.push(segment);
          for (const char of item.str) {
            segment.str += char;
            yield;
          }
        } else {
          result.push(item);
          yield;
        }
      }
    })();
  }

  function zGetTypewriterText(myId: string): string | CustomTextStyling {
    if (!zHasCurrentProcessor(myId, "Dialogue typewriter text")) return "";
    const dialogue = zQueue[myId].processors[0].dialogueProcessors[0].dialogue;
    const text = zGetText(dialogue.text);
    const source =
      typeof text === "object" && "content" in text ? text.content : text;
    const progress = zTypewriterProgress[myId] ?? 0;
    if (typeof source === "string") {
      return source.slice(0, progress);
    }
    let remaining = progress;
    const result: CustomTextStyling = [];
    for (const item of source) {
      if (typeof item === "string") {
        if (remaining <= 0) continue;
        result.push(item.slice(0, remaining));
        remaining -= item.length;
      } else if ("str" in item && typeof item.str === "string") {
        if (remaining <= 0) continue;
        result.push({ ...item, str: item.str.slice(0, remaining) });
        remaining -= item.str.length;
      } else {
        if (remaining >= 0) result.push(item);
      }
    }
    return result;
  }

  function zTickTypewriter(myId: string) {
    if (!JICTreeCheck("Dialogue typewriter state", zTypewriters, myId)) return;
    const effect = zTypewriters[myId];
    if (!effect) return;
    const result = effect.next();
    if (!zHasCurrentProcessor(myId, "Dialogue typewriter processor")) {
      delete zTypewriters[myId];
      delete zTypewriterProgress[myId];
      return;
    }
    const dialogue = zQueue[myId].processors[0].dialogueProcessors[0];
    if (!result.done) {
      zTypewriterProgress[myId] = (zTypewriterProgress[myId] ?? 0) + 1;
      zSetTypewriterPreview(myId, dialogue.dialogue as Dialogue);
    }
    if (
      "callbacks" in dialogue.dialogue &&
      dialogue.dialogue.callbacks &&
      "onTypewrite" in dialogue.dialogue.callbacks
    ) {
      const callbacks = dialogue.dialogue
        .callbacks as LifecycleCallbacks<false> & TypewriterCallbacks;
      callbacks.onTypewrite(
        zTypewriterProgress[myId] ?? 0,
        zGetTypewriterText(myId),
      );
    }
    if (result.done) {
      delete zTypewriters[myId];
      delete zTypewriterProgress[myId];
      if (dialogue.dialogue.type === "static") {
        const state = dialogue.cmState as ZCMState_StaticTypewritten;
        state.isWaitingTime = true;
        state.elapsed = 0;
      }
    }
  }

  function zBeginTypewriter(myId: string, processor: ZDialogueProcessor) {
    const dialogue = processor.dialogue as Dialogue;
    zTypewriterProgress[myId] = 0;
    zTypewriters[myId] = zTypewriter(dialogue.text);
  }

  function zSetTypewriterPreview(myId: string, dialogue: Dialogue) {
    const text = zGetText(dialogue.text);
    const source =
      typeof text === "object" && "content" in text ? text.content : text;
    const progress = zTypewriterProgress[myId] ?? 0;
    let preview: ZText;
    if (typeof source === "string") {
      preview = source.slice(0, progress);
    } else {
      let remaining = progress;
      const result: CustomTextStyling = [];
      for (const item of source) {
        if (typeof item === "string") {
          if (remaining <= 0) continue;
          result.push(item.slice(0, remaining));
          remaining -= item.length;
        } else if ("str" in item && typeof item.str === "string") {
          if (remaining <= 0) continue;
          result.push({ ...item, str: item.str.slice(0, remaining) });
          remaining -= item.str.length;
        } else {
          if (remaining >= 0) result.push(item);
        }
      }
      preview = result;
    }
    if (dialogue.type === "click-to-end") {
      zSetMessage(myId, dialogue, [
        ...(typeof preview === "string" ? [{ str: preview }] : [...preview]),
        { str: "\nClick to continue", style: { color: "gray" } },
      ] as CustomTextStyling);
    } else {
      zSetMessage(myId, dialogue, preview);
    }
  }

  function zCreateInputMessage(
    dialogue: InputDialogue | OptionDialogue,
    extra: ZText,
    instructions: string,
  ): CustomTextStyling {
    const source =
      typeof dialogue.text === "object" && "content" in dialogue.text
        ? dialogue.text.content
        : dialogue.text;
    const content =
      typeof source === "string" ? [{ str: source }] : [...source];
    const extraContent =
      typeof extra === "string"
        ? [{ str: extra }]
        : "content" in (extra as object)
          ? typeof (extra as TextWithDisplayOptions).content === "string"
            ? [{ str: (extra as TextWithDisplayOptions).content as string }]
            : [
                ...((extra as TextWithDisplayOptions)
                  .content as CustomTextStyling),
              ]
          : [...(extra as CustomTextStyling)];
    return [
      { str: instructions + "\n", style: { color: "gray" } },
      ...content,
      ...extraContent,
    ];
  }

  function zInputError(
    dialogue: InputDialogue | OptionDialogue,
    extra: string,
    error: string,
    instructions: string,
  ): CustomTextStyling {
    return zCreateInputMessage(
      dialogue,
      [
        { str: extra },
        { str: "\n" + error, style: { color: "red" } },
      ] as CustomTextStyling,
      instructions,
    );
  }

  function zStartDialogue(
    myId: string,
    processor: ZDialogueProcessor,
  ): boolean {
    const dialogue = processor.dialogue as Dialogue;
    const callbacks = (dialogue.callbacks ?? {}) as LifecycleCallbacks<boolean>;
    const ran = zRunCallback(() => callbacks.onStart?.(myId, zTakeBackHelper));
    if (!ran.ok) return false;
    if (ran.result !== undefined) {
      const kind = zResultKind(ran.result);
      if (kind.kind === "error") return false;
    }
    return true;
  }

  function zBeginCurrentDialogue(myId: string) {
    if (!JICTreeCheck("Dialogue player queue", zQueue, myId)) return;
    if (
      !JICTreeCheck("Dialogue queue sequence", zQueue, myId, "processors", 0)
    ) {
      return;
    }
    const sequence = zQueue[myId]?.processors[0];
    if (!sequence) return;
    const processor = sequence.dialogueProcessors[0];
    if (!processor) {
      zEndSequence(myId);
      return;
    }

    const dialogue = processor.dialogue as Dialogue;
    if (processor.cmState.hasBegun) return;
    if (!zStartDialogue(myId, processor)) {
      zSkipCurrentDialogue(myId);
      return;
    }
    processor.cmState.hasBegun = true;

    if (dialogue.type === "static") {
      if (dialogue.typewritten) {
        zBeginTypewriter(myId, processor);
        zSetTypewriterPreview(myId, dialogue);
      } else {
        zSetMessage(myId, dialogue, zGetText(dialogue.text));
      }
    } else if (dialogue.type === "click-to-end") {
      if (dialogue.typewritten) {
        zBeginTypewriter(myId, processor);
        zSetMessage(myId, dialogue, [
          { str: "Click to continue", style: { color: "gray" } },
        ]);
      } else {
        zSetMessage(myId, dialogue, [
          { str: "Click to continue", style: { color: "gray" } },
        ]);
      }
    } else if (dialogue.type === "input") {
      delete zPlayerInput[myId];
      zSetMessage(
        myId,
        dialogue,
        zCreateInputMessage(
          dialogue,
          "\nInput: [  ]",
          "Type your input in chat",
        ),
      );
      UIUnited.CustomButtons.set(myId, "ok_im", {
        id: "ok_im",
        description: "OK",
        icon: "play",
        keycode: "KeyE",
      });
    } else if (dialogue.type === "options") {
      if (dialogue.options.length > 10) {
        Logger.error("[DialogueFramework] Options cannot exceed 10");
        zEndCurrentDialogue(myId);
        return;
      }
      delete zSelectedOption[myId];
      zSetMessage(
        myId,
        dialogue,
        zCreateInputMessage(
          dialogue,
          "\nSelected: [  ]",
          "Press number keys to select options, or click the option",
        ),
      );
      for (let i = 0; i < dialogue.options.length; i++) {
        UIUnited.CustomButtons.set(myId, String(i), {
          id: String(i),
          description: dialogue.options[i],
          icon: "arrow-left",
          keycode: `Digit${i}`,
        });
      }
      UIUnited.CustomButtons.set(myId, "ok_om", {
        id: "ok_om",
        description: "OK",
        icon: "play",
        keycode: "KeyE",
      });
    }
  }

  function zInsertFollowUps(myId: string, followUps: Dialogue[]) {
    if (!JICTreeCheck("Dialogue follow-up queue", zQueue, myId)) return;
    if (
      !JICTreeCheck(
        "Dialogue follow-up sequence",
        zQueue,
        myId,
        "processors",
        0,
      )
    ) {
      return;
    }
    const sequence = zQueue[myId]?.processors[0];
    if (!sequence) return;
    sequence.dialogueProcessors.unshift(...zPrepare(followUps));
  }

  function zEndSequence(myId: string) {
    if (!JICTreeCheck("Dialogue sequence queue", zQueue, myId)) return;
    if (!JICTreeCheck("Dialogue sequence", zQueue, myId, "processors", 0))
      return;
    const sequence = zQueue[myId]?.processors[0];
    if (!sequence) return;
    zRunCallback(() => sequence.onEnd?.(myId));
    zQueue[myId].processors.shift();
    zBeginCurrentDialogue(myId);
  }

  function zSkipCurrentDialogue(myId: string) {
    if (!zHasCurrentProcessor(myId, "Dialogue skipped processor")) return;
    const sequence = zQueue[myId]?.processors[0];
    if (!sequence) return;
    const processor = sequence.dialogueProcessors[0];
    if (!processor) return zEndSequence(myId);
    zClearUI(myId, processor.dialogue as Dialogue);
    zCleanButtons(myId);
    delete zTypewriters[myId];
    delete zTypewriterProgress[myId];
    sequence.dialogueProcessors.shift();
    if (sequence.dialogueProcessors.length === 0) {
      zEndSequence(myId);
    } else {
      zBeginCurrentDialogue(myId);
    }
  }

  function zEndCurrentDialogue(myId: string) {
    if (!zHasCurrentProcessor(myId, "Dialogue completed processor")) return;
    const sequence = zQueue[myId]?.processors[0];
    if (!sequence) return;
    const processor = sequence.dialogueProcessors[0];
    if (!processor) {
      zEndSequence(myId);
      return;
    }
    const dialogue = processor.dialogue as Dialogue;

    let followUps: Dialogue[] = [];
    const callback = (dialogue.callbacks as LifecycleCallbacks<boolean>).onDone;
    if (dialogue.type === "static" || dialogue.type === "click-to-end") {
      const ran = zRunCallback(() => (callback ? callback(myId) : undefined));
      if (ran.ok) {
        const kind = zResultKind(ran.result);
        if (kind.kind === "success") followUps = kind.next;
      }
    }

    zClearUI(myId, dialogue);
    delete zTypewriters[myId];
    zCleanButtons(myId);

    sequence.dialogueProcessors.shift();
    if (followUps.length > 0) zInsertFollowUps(myId, followUps);

    if (sequence.dialogueProcessors.length === 0) {
      zEndSequence(myId);
      return;
    }
    zBeginCurrentDialogue(myId);
  }

  function zEndInputDialogue(myId: string): boolean {
    if (!zHasCurrentProcessor(myId, "Dialogue input processor")) return false;
    const processor = zQueue[myId].processors[0].dialogueProcessors[0];
    if (processor.dialogue.type !== "input") return false;
    const dialogue = processor.dialogue;
    const input = zPlayerInput[myId];
    if (input === undefined) {
      zSetCurrentError(myId, "No input given");
      zSetMessage(
        myId,
        dialogue,
        zInputError(
          dialogue,
          "\nInput: [  ]",
          "No input given",
          "Type your input in chat",
        ),
      );
      return false;
    }
    const callback = dialogue.callbacks?.onDone;
    if (callback) {
      let followUps: Dialogue[] = [];
      let ran;
      if (callback.length >= 3) {
        ran = zRunCallback(() =>
          (callback as (...args: unknown[]) => unknown)(
            myId,
            zTakeBackHelper,
            input,
          ),
        );
      } else {
        ran = zRunCallback(() =>
          (callback as (...args: unknown[]) => unknown)(myId, input),
        );
      }
      if (!ran.ok) {
        zSetMessage(
          myId,
          dialogue,
          zInputError(
            dialogue,
            `\nInput: [ ${input} ]`,
            "Internal callback error",
            "Type your input in chat",
          ),
        );
        return false;
      }
      const kind = zResultKind(ran.result);
      if (kind.kind === "error") {
        zSetMessage(
          myId,
          dialogue,
          zInputError(
            dialogue,
            `\nInput: [ ${input} ]`,
            kind.message,
            "Type your input in chat",
          ),
        );
        return false;
      }
      if (kind.kind === "success" && kind.next.length > 0) {
        followUps = kind.next;
      }
      const sequence = zQueue[myId]?.processors[0];
      zClearUI(myId, dialogue);
      delete zPlayerInput[myId];
      zCleanButtons(myId);
      if (sequence) {
        sequence.dialogueProcessors.shift();
        if (followUps.length > 0) zInsertFollowUps(myId, followUps);
      }
    } else {
      const sequence = zQueue[myId]?.processors[0];
      zClearUI(myId, dialogue);
      delete zPlayerInput[myId];
      zCleanButtons(myId);
      if (sequence) sequence.dialogueProcessors.shift();
    }
    if (zQueue[myId]?.processors[0]?.dialogueProcessors.length === 0) {
      zEndSequence(myId);
    } else {
      zBeginCurrentDialogue(myId);
    }
    return true;
  }

  function zEndOptionDialogue(myId: string): boolean {
    if (!zHasCurrentProcessor(myId, "Dialogue options processor")) return false;
    const processor = zQueue[myId].processors[0].dialogueProcessors[0];
    if (processor.dialogue.type !== "options") return false;
    const dialogue = processor.dialogue;
    const index = zSelectedOption[myId];
    if (index === undefined) {
      zSetMessage(
        myId,
        dialogue,
        zInputError(
          dialogue,
          "\nSelected: [  ]",
          "No input given",
          "Press number keys to select options, or click the option",
        ),
      );
      return false;
    }
    const option = dialogue.options[index];
    if (option === undefined) return false;
    const callback = dialogue.callbacks?.onDone;
    if (callback) {
      let followUps: Dialogue[] = [];
      let ran;
      if (callback.length >= 4) {
        ran = zRunCallback(() =>
          (callback as (...args: unknown[]) => unknown)(
            myId,
            zTakeBackHelper,
            index,
            option,
          ),
        );
      } else {
        ran = zRunCallback(() =>
          (callback as (...args: unknown[]) => unknown)(myId, index, option),
        );
      }
      if (!ran.ok) {
        zSetMessage(
          myId,
          dialogue,
          zInputError(
            dialogue,
            `\nSelected: [ ${option} ]`,
            "Internal callback error",
            "Press number keys to select options, or click the option",
          ),
        );
        return false;
      }
      const kind = zResultKind(ran.result);
      if (kind.kind === "error") {
        zSetMessage(
          myId,
          dialogue,
          zInputError(
            dialogue,
            `\nSelected: [ ${option} ]`,
            kind.message,
            "Press number keys to select options, or click the option",
          ),
        );
        return false;
      }
      if (kind.kind === "success" && kind.next.length > 0) {
        followUps = kind.next;
      }
      const sequence = zQueue[myId]?.processors[0];
      zClearUI(myId, dialogue);
      delete zSelectedOption[myId];
      zCleanButtons(myId);
      if (sequence) {
        sequence.dialogueProcessors.shift();
        if (followUps.length > 0) zInsertFollowUps(myId, followUps);
      }
    } else {
      const sequence = zQueue[myId]?.processors[0];
      zClearUI(myId, dialogue);
      delete zSelectedOption[myId];
      zCleanButtons(myId);
      if (sequence) sequence.dialogueProcessors.shift();
    }
    if (zQueue[myId]?.processors[0]?.dialogueProcessors.length === 0) {
      zEndSequence(myId);
    } else {
      zBeginCurrentDialogue(myId);
    }
    return true;
  }

  function zEndClickDialogue(myId: string): boolean {
    if (!zHasCurrentProcessor(myId, "Dialogue click processor")) return false;
    const processor = zQueue[myId].processors[0].dialogueProcessors[0];
    if (processor.dialogue.type !== "click-to-end") return false;
    const dialogue = processor.dialogue;
    const hasTypewriter = JICTreeCheck(
      "Dialogue click typewriter",
      zTypewriters,
      myId,
    );
    if (hasTypewriter && dialogue.clickToSkip) {
      delete zTypewriters[myId];
      delete zTypewriterProgress[myId];
      zSetMessage(myId, dialogue, zGetText(dialogue.text));
      return false;
    }
    if (hasTypewriter) return false;

    const callback = dialogue.callbacks?.onDone;
    let followUps: Dialogue[] = [];
    if (callback) {
      let ran;
      if (callback.length >= 2) {
        ran = zRunCallback(() =>
          (callback as (...args: unknown[]) => unknown)(myId, zTakeBackHelper),
        );
      } else {
        ran = zRunCallback(() =>
          (callback as (...args: unknown[]) => unknown)(myId),
        );
      }
      if (!ran.ok) {
        zSetMessage(myId, dialogue, [
          { str: "Internal callback error", style: { color: "red" } },
          { str: "\nClick to continue", style: { color: "gray" } },
        ] as CustomTextStyling);
        return false;
      }
      const kind = zResultKind(ran.result);
      if (kind.kind === "error") {
        zSetMessage(myId, dialogue, [
          { str: kind.message, style: { color: "red" } },
          { str: "\nClick to continue", style: { color: "gray" } },
        ] as CustomTextStyling);
        return false;
      }
      if (kind.kind === "success") followUps = kind.next;
    }

    zClearUI(myId, dialogue);
    const sequence = zQueue[myId]?.processors[0];
    if (sequence) {
      sequence.dialogueProcessors.shift();
      if (followUps.length > 0) zInsertFollowUps(myId, followUps);
    }
    if (zQueue[myId]?.processors[0]?.dialogueProcessors.length === 0) {
      zEndSequence(myId);
    } else {
      zBeginCurrentDialogue(myId);
    }
    return true;
  }

  /**
   * Supplies chat input to the active input message.
   * @returns `false` when the chat message was consumed by the dialogue.
   */
  export function onPlayerChat(myId: string, message: string): false | void {
    if (!zHasCurrentProcessor(myId, "Dialogue chat input processor")) return;
    const processor = zQueue[myId].processors[0].dialogueProcessors[0];
    if (processor.dialogue.type !== "input") return;
    zPlayerInput[myId] = message;
    zSetMessage(
      myId,
      processor.dialogue,
      zCreateInputMessage(
        processor.dialogue,
        `\nInput: [ ${message} ]`,
        "Type your input in chat",
      ),
    );
    return false;
  }

  /** Handles dialogue custom-button presses, including option selection and confirmation. */
  export function onPlayerPressedButton(myId: string, id: string) {
    if (!zHasCurrentProcessor(myId, "Dialogue button processor")) return;
    const processor = zQueue[myId].processors[0].dialogueProcessors[0];
    if (id === "ok_im" && processor.dialogue.type === "input") {
      zEndInputDialogue(myId);
    } else if (
      processor.dialogue.type === "options" &&
      !Number.isNaN(Number(id))
    ) {
      const index = Number(id);
      if (index >= 0 && index < processor.dialogue.options.length) {
        zSelectedOption[myId] = index;
        zSetMessage(
          myId,
          processor.dialogue,
          zCreateInputMessage(
            processor.dialogue,
            `\nSelected: [ ${processor.dialogue.options[index]} ]`,
            "Press number keys to select options, or click the option",
          ),
        );
      }
    } else if (id === "ok_om" && processor.dialogue.type === "options") {
      zEndOptionDialogue(myId);
    }
  }

  /** Advances the active click-to-end dialogue for a player. */
  export function onPlayerClick(myId: string) {
    zEndClickDialogue(myId);
  }

  function zPollQueued(myId: string) {
    if (!zHasCurrentProcessor(myId, "Dialogue tick processor")) return;
    const processor = zQueue[myId].processors[0].dialogueProcessors[0];
    if (processor.dialogue.type !== "static") return;
    const state = processor.cmState as ZCMState_StaticTypewritten;
    if (!state.isWaitingTime) return;
    state.elapsed = (state.elapsed ?? 0) + 1;
    const duration =
      processor.dialogue.time ?? (processor.dialogue.typewritten ? 1 : 2);
    if (state.elapsed >= duration) zEndCurrentDialogue(myId);
  }

  /** Advances active typewriters and timed messages for all connected players. */
  export function tick() {
    for (const myId of api.getPlayerIds()) {
      if (!JICTreeCheck("Dialogue player queue", zQueue, myId)) continue;
      zPollQueued(myId);
      zTickTypewriter(myId);
      zBeginCurrentDialogue(myId);
    }
  }
  export function plug(cr: CallbackRegistry) {
    cr.add("onPlayerJoin", onPlayerJoin, [UIUnited.onPlayerJoin]);
    cr.add("onPlayerLeave", onPlayerLeave, [UIUnited.onPlayerLeave]);
    cr.add("tick", tick);
    cr.add("onPlayerClick", onPlayerClick);
    cr.add("onPlayerPressedButton", onPlayerPressedButton);
    cr.add("onPlayerChat", onPlayerChat);
  }

  export const zTypewriter_legacy = zTypewriter;
  export const zTypewriter_itoSym_legacy = zTypewriter_itoSym;
  export const zTypeToIcon_legacy = zTypeToIcon;
  export function zBeginCurrentDialogueAlias(myId: string) {
    zBeginCurrentDialogue(myId);
  }
  export function zEndCurrentDialogueAlias(myId: string) {
    zEndCurrentDialogue(myId);
  }
}
