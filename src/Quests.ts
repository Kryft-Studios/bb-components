import { CustomTextStyling } from "bloxd-types";
import { UserCallbacks } from "bloxd-types";
import { Logger } from "./Logger";
import { PlayerId } from "bloxd-types";
import SeqIDs from "seq-ids";
import { UIUnited } from "./UIUnited";
import { BWF } from "./BudgetedWork";
import mitt from "mitt";
import { ShopItem } from "bloxd-types";
import { JICTreeCheck } from "./JustInCase";
import { zDatabase } from "./Database";
import { CallbackRegistry } from "./CallbackRegistry";

/**
 * Quest definitions, tracking, heartbeat processing, and player-facing UI.
 * Configure callbacks with {@link init}, initialize
 * {@link QuestBackpack.initialize} once, register definitions in
 * {@link QuestRegistry}, and forward configured runtime callbacks.
 */
export namespace QuestFramework {
  /** A quest definition with per-player runtime and UI state. */
  export class Quest {
    constructor(public configuration: QuestHandler.QuestConfiguration) {}
    heartbeatIds: Record<PlayerId, { callbackName: string; id: string }[]> = {};
    /** Registers the quest's heartbeat callbacks for a player. */
    assignHeartbeats(myId: string) {
      const collected: QuestHandler.zHeartbeatCallbacksRegistry = {};
      const killer = {};
      const state = {};
      this.configuration.callbacks.heartbeat.heartbeats.forEach((a) => {
        collected[a.callbackName] ??= new Map();
        collected[a.callbackName].set(QuestHandler.ID.new() as string, {
          myId,
          killer,
          state,
          checklist: this.checklist[myId],
          //@ts-ignore
          callback: a.callback,
          after: (myId, state, checklist, killer) => {
            if (
              killer.shouldKill &&
              !this.configuration.callbacks.heartbeat.manuallyCompleted
            ) {
              this.killQuest(myId, "completed");
            }
          },
        });
      });
      if (this.configuration.checklist) {
        for (const [checklistItemName, checklistItem] of Object.entries(
          this.configuration.checklist,
        )) {
          for (const heartbeat of checklistItem.heartbeats) {
            collected[heartbeat.callbackName] ??= new Map();
            collected[heartbeat.callbackName].set(
              QuestHandler.ID.new() as string,
              {
                myId,
                killer,
                state,
                checklist: this.checklist[myId],
                //@ts-ignore
                callback: heartbeat.callback,
                after: (myId, state, checklist, killer) => {
                  if (checklist[checklistItemName]) {
                    this.makeUI(myId);
                  }
                },
              },
            );
          }
        }
      }
      const entrs = Object.entries(collected);
      this.heartbeatIds[myId] = entrs.flatMap((a) =>
        [...a[1].keys()].map((b) => ({
          callbackName: a[0],
          id: b,
        })),
      );
      for (const entry of entrs) {
        const reg = QuestHandler.zHeartbeatCallbacksRegistry[entry[0]];
        if (!reg) {
          Logger.error("Tried to register a callback that isnt configurated.");
          continue;
        }
        for (const a of entry[1].entries()) {
          reg.set(a[0], a[1]);
        }
      }
    }
    /** Starts this quest for a player; the caller owns active-quest selection. */
    assign(myId: string) {
      const completeable = !!(
        this.configuration.callbacks.heartbeat.prechecker &&
        this.configuration.callbacks.heartbeat.prechecker(myId)
      );
      if (
        completeable &&
        !this.configuration.callbacks.heartbeat.manuallyCompleted
      ) {
        QuestHandler.events.emit("killQuest", {
          myId,
          quest: this,
          reason: "prechecked",
        });
        return;
      }
      QuestHandler.events.emit("startQuest", {
        myId,
        quest: this,
      });
      const self = this;
      this.heartbeatIds[myId] = [];
      this.completeable[myId] = completeable;
      this.checklist[myId] = Object.fromEntries(
        Object.keys(this.configuration.checklist ?? {}).map((a) => [a, false]),
      );
      this.makeUI(myId);
      BWF.assign(function* (global, local) {
        if (self.configuration.callbacks.begin) {
          try {
            const fn = self.configuration.callbacks.begin(myId);
            yield;
            let done = false;
            while (!done) {
              if (!api.playerIsInGame(myId)) return; // mf left bruh + this was probably handled by onPlayerLeave
              done = fn.next().done;
              yield;
            }
          } catch (e) {
            Logger.error(
              "QuestHandler.assign: While assigning quest",
              self.configuration.name ?? self.QuestID,
              "for",
              myId,
              "(" + api.getEntityName(myId) + ")",
              "a error hit. So, continued anyway.",
            );
          }
        }
        self.assignHeartbeats(myId);
      });
    }
    QuestID: string = QuestHandler.ID.new() as string;
    lastUIUpdateCache: Record<PlayerId, [boolean, boolean, boolean[]]> = {};
    completeable: Record<PlayerId, boolean> = {};
    checklist: Record<PlayerId, QuestHandler.QuestChecklistState> = {};
    /** Emits a request to clear this quest's UI for the player. */
    clearUI(myId: string) {
      QuestHandler.events.emit("uiUpdated", {
        myId,
        quest: this,
        type: "clear",
      });
    }
    /** Ends this quest if it is active, removes heartbeats, and emits completion. */
    killQuest(
      myId: string,
      reason: Exclude<
        QuestHandler.ZEvents["killQuest"]["reason"],
        "prechecked"
      >,
      iAmNotOPL: boolean = true,
      requestsNoEnd: boolean = false,
    ) {
      if (QuestHandler.zActiveQuest[myId] !== this) return;
      this.removeHeartbeats(myId);
      if (iAmNotOPL) {
        this.clearUI(myId);
        if (!requestsNoEnd && this.configuration.callbacks.end) {
          const self = this;
          BWF.assign(function* (global, local) {
            const yielder = self.configuration.callbacks.end(myId);
            yield;
            try {
              let done = yielder.next().done;

              while (!done) {
                yield;
                done = yielder.next().done;
              }
            } catch (e) {
              Logger.error(
                "QuestHandler.killQuest: While ending quest",
                self.configuration.name ?? self.QuestID,
                "for",
                myId,
                "(" + api.getEntityName(myId) + ")",
                ", hit a error:",
                Logger.errorToString(e),
              );
            }
          });
        }
      }
      if (QuestHandler.zActiveQuest[myId] === this)
        delete QuestHandler.zActiveQuest[myId];
      QuestHandler.events.emit("killQuest", {
        myId,
        quest: this,
        reason,
      });
      delete this.lastUIUpdateCache[myId];
      delete this.completeable[myId];
      delete this.heartbeatIds[myId];
    }
    /** Emits a request to refresh this quest's UI. */
    makeUI(myId: string) {
      QuestHandler.events.emit("uiUpdated", {
        myId,
        quest: this,
        type: "normal",
      });
    }
    /** Removes this quest's heartbeat callbacks for the player. */
    removeHeartbeats(myId: string) {
      if (this.heartbeatIds[myId])
        for (const heartbeatId of this.heartbeatIds[myId]) {
          QuestHandler.zHeartbeatCallbacksRegistry[
            heartbeatId.callbackName
          ]?.delete(heartbeatId.id);
        }
    }
    /** Runs the optional leave callback and cleans up an active quest. */
    onLeave(myId: string) {
      if (QuestHandler.zActiveQuest[myId] === this) {
        if (this.configuration.callbacks.playerLeaves) {
          QuestHandler.Fenced(this.configuration.callbacks.playerLeaves, myId);
        }

        this.killQuest(myId, "manually-killed-requests-no-end", false);
      }
    }
  }

  /** Quest events, heartbeat callback wiring, and shared runtime state. */
  export namespace QuestHandler {
    export type ZEvents = {
      killQuest: {
        myId: string;
        quest: Quest;
        reason:
          | "prechecked"
          | "manually-killed"
          | "manually-killed-requests-no-end"
          | "completed";
      };
      uiUpdated: {
        myId: string;
        quest: Quest;
        type: "clear" | "normal";
      };
      startQuest: {
        myId: string;
        quest: Quest;
      };
    };
    export const events = mitt<ZEvents>();
    export const ID = new SeqIDs(36);
    export const zActiveQuest: Record<PlayerId, Quest | undefined> = {};
    export function onPlayerLeave(myId: string) {
      if (zActiveQuest[myId]) zActiveQuest[myId].onLeave(myId);
    }
    export const HEARTBEAT_KILL = Symbol("Kill the heartbeat");
    export type zHeartbeatCallbacksRegistry = {
      [K in UserCallbacks]?: Map<
        string,
        {
          callback: HeartbeatCallback<K>;
          state: HeartbeatState;
          killer: Killer;
          checklist: QuestChecklistState;
          myId: string;
          before?: HeartbeatCallback<K, typeof HEARTBEAT_KILL>;
          after?: HeartbeatCallback<K, typeof HEARTBEAT_KILL>;
        }
      >;
    };
    /** Registry for heartbeat callbacks' hearbeats. Note: this does not handle killer. */
    export const zHeartbeatCallbacksRegistry: zHeartbeatCallbacksRegistry = {};
    /** Registry for heartbeat callback handlers. run all these callback  */
    export const HeartbeatCallbackHandlers: {
      [K in UserCallbacks]?: (
        ...parameters: Parameters<(typeof globalThis)[K]>
      ) => void;
    } = {};
    /** Hook names whose handlers should be created by {@link configurate}. */
    export interface InitializationConfiguration {
      heartbeatCallbacks: UserCallbacks[];
    }
    export function Fenced<Fn extends Function>(
      callback: Fn,
      ...args: Fn extends (...args: any[]) => any ? Parameters<Fn> : []
    ): (Fn extends (...args: any[]) => any ? ReturnType<Fn> : void) | void {
      try {
        let returnVal = callback(...args);
        return returnVal;
      } catch (e) {
        Logger.error(
          "[QuestHandler.Fenced.FENCEDFAIL]: ",
          Logger.errorToString(e),
        );
        return;
      }
    }
    /** Registers handlers for the selected Bloxd callbacks. */
    export function configurate(configuration: InitializationConfiguration) {
      for (const callback of configuration.heartbeatCallbacks) {
        zHeartbeatCallbacksRegistry[callback] = new Map();
        HeartbeatCallbackHandlers[callback] = (
          ...args: Parameters<(typeof globalThis)[UserCallbacks]>
        ) => {
          for (const [heartbeatName, heartbeat] of zHeartbeatCallbacksRegistry[
            callback
          ].entries()) {
            if (heartbeat.before) {
              const res = Fenced(
                heartbeat.before,
                //@ts-ignore
                heartbeat.myId,
                heartbeat.state,
                heartbeat.killer,
                heartbeat.checklist,
                ...args,
              );
              if (res === HEARTBEAT_KILL) {
                zHeartbeatCallbacksRegistry[callback].delete(heartbeatName);
                continue;
              }
            }
            Fenced(
              heartbeat.callback, //@ts-ignore
              heartbeat.myId,
              heartbeat.state,
              heartbeat.checklist,
              heartbeat.killer,
              ...args,
            );
            if (heartbeat.after) {
              const res = Fenced(
                heartbeat.after,
                //@ts-ignore
                heartbeat.myId,
                heartbeat.state,
                heartbeat.checklist,
                heartbeat.killer,
                ...args,
              );
              if (res === HEARTBEAT_KILL) {
                zHeartbeatCallbacksRegistry[callback].delete(heartbeatName);
                continue;
              }
            }
          }
        };
      }
    }
    export type QuestChecklistState = Readonly<Record<string, boolean>>;
    export type HeartbeatState = Record<string, unknown>;
    export interface Killer {
      shouldKill?: boolean;
    }
    /** Quest heartbeat callback plus the original Bloxd callback parameters. */
    export type HeartbeatCallback<
      K extends UserCallbacks,
      ReturnValMod = void,
    > = (
      myId: string,
      state: HeartbeatState,
      checklist: QuestChecklistState,
      killer: Killer,
      ...parameters: Parameters<(typeof globalThis)[K]>
    ) => void | ReturnValMod;
    /** Associates a quest callback with one Bloxd callback hook. */
    export type Heartbeat = {
      [K in UserCallbacks]: {
        /** You must later run this callback in HeartbeatCallbackHandlers */
        callbackName: K;
        callback: HeartbeatCallback<K>;
      };
    }[UserCallbacks];
    export interface QuestChecklistItem {
      icon?: string;
      smallDescription?: string | CustomTextStyling;
      heartbeats: Heartbeat[];
    }
    export type QuestChecklist = Record<string, QuestChecklistItem>;
    /** Defines UI metadata, checklist items, and lifecycle callbacks for a quest. */
    export interface QuestConfiguration {
      icon?: string;
      name?: string;
      description?: string | CustomTextStyling;
      checklist?: QuestChecklist;
      callbacks: Callbacks;
      noManualRemove?: boolean;
      // autoSavedInDb?: boolean; // default true // not impl this for now.
    }
    /** Quest begin/end generators, precheck, heartbeat, and leave callbacks. */
    export interface Callbacks {
      begin?(myId: string): Generator;
      heartbeat: {
        manuallyCompleted?: boolean;
        prechecker?(myId: string): boolean;
        heartbeats: Heartbeat[];
      };
      end?(myId: string): Generator;
      playerLeaves?(myId: string): void;
    }
  }
  /** Registers quests by stable ID and supports reverse lookup by instance. */
  export namespace QuestRegistry {
    const map = new Map<string, Quest>();
    const reverseMap = new Map<Quest, string>();
    /** Registers or replaces a quest under an ID. */
    export function register(id: string, q: Quest) {
      const oldQuest = map.get(id);

      if (oldQuest) {
        Logger.warn('QuestRegistry.register: Redefinition of quest "', id, '"');
        reverseMap.delete(oldQuest);
      }

      const oldId = reverseMap.get(q);

      if (oldId) {
        map.delete(oldId);
      }

      map.set(id, q);
      reverseMap.set(q, id);
    }
    /** Looks up a quest by ID, warning when the ID is unknown. */
    export function get$quest(id: string): void | Quest {
      if (!map.has(id)) {
        Logger.warn('QuestRegistry.get$quest: unknown quest "', id, '"');
        return;
      }
      return map.get(id);
    }
    /** Returns the registered ID for a quest instance, if registered. */
    export function get$id(q: Quest): void | string {
      if (!reverseMap.has(q)) {
        Logger.warn('QuestRegistry.get$id: unknown quest "', q, '"');
        return;
      }
      return reverseMap.get(q);
    }
    export function has$id(q: string) {
      return map.has(q);
    }

    export function has$quest(q: Quest) {
      return reverseMap.has(q);
    }
  }

  /** Renders quest shop items and active quest information. */
  export namespace QuestUI {
    const defaultConfig: typeof config = {
      shopCategoryKey: "Quests",
      uiUnitedRITId: "quest_information",
      onBoughtMessage: {
        ifCompleteable: "You completed this quest!",
        ifTracking: "You are now tracking this QuestHandler.",
      },
      questHeader: ["Quests"],
      checklistHeader: ["Checklist"],
      icons: {
        ifChecklistItemComplete: "fa-check",
        ifChecklistItemIncomplete: "fa-square-dashed",
      },
      removerDescription: "Removes a quest",
    };
    /** Optional labels, icons, and UI collection ID for the quest interface. */
    export type Config = {
      shopCategoryKey?: string;
      onBoughtMessage?: {
        ifCompleteable?: string;
        ifTracking?: string;
      };
      questHeader?: CustomTextStyling;
      checklistHeader?: CustomTextStyling;
      uiUnitedRITId?: string;
      icons?: {
        ifChecklistItemComplete?: string;
        ifChecklistItemIncomplete?: string;
      };
      removerDescription?: string;
    };
    let config!: Required<Config> & {
      icons: Required<Config["icons"]>;
      onBoughtMessage: Required<Config["onBoughtMessage"]>;
    };
    export function clearUI(info: { myId: string; quest: Quest }) {
      api.createShopItemForPlayer(
        info.myId,
        config.shopCategoryKey,
        `Quest_${info.quest.QuestID}`,
        { image: "Dirt", hidden: true },
      );
      UIUnited.RightInfoText.set(info.myId, config.uiUnitedRITId, []);
    }
    export function updateUI(info: { myId: string; quest: Quest }) {
      const active = info.quest === QuestHandler.zActiveQuest[info.myId];
      const chklistVals = Object.values(info.quest.checklist[info.myId]);
      if (
        info.quest.lastUIUpdateCache[info.myId] &&
        info.quest.completeable[info.myId] ===
          info.quest.lastUIUpdateCache[info.myId][0] &&
        active === info.quest.lastUIUpdateCache[info.myId][1] &&
        info.quest.lastUIUpdateCache[info.myId][2].every(
          (a, i) => chklistVals[i] === a,
        )
      )
        return;
      info.quest.lastUIUpdateCache[info.myId] = [
        info.quest.completeable[info.myId],
        active,
        chklistVals,
      ];
      const completable = info.quest.completeable[info.myId];
      api.createShopItemForPlayer(
        info.myId,
        config.shopCategoryKey,
        `Quest_${info.quest.QuestID}`,
        {
          image: info.quest.configuration.icon,

          buyButtonText: completable
            ? "Complete"
            : active
              ? "Untrack"
              : "Track",
          onBoughtMessage: completable
            ? config.onBoughtMessage.ifCompleteable
            : active
              ? "Now untracking this quest."
              : config.onBoughtMessage.ifTracking,

          customTitle: info.quest.configuration.name,
          description: [
            "[",
            QuestRegistry.get$id(info.quest) as string,
            "]",
            ...(typeof info.quest.configuration.description === "string"
              ? [info.quest.configuration.description]
              : info.quest.configuration.description),
          ],
          redDot: completable,
          isSelected: active,
          ...(!active ? { sortPriority: 1 } : {}),
        },
      );
      if (active) {
        UIUnited.RightInfoText.set(info.myId, config.uiUnitedRITId, [
          ...config.questHeader,
          "\n",
          ...(info.quest.configuration.icon
            ? [{ icon: info.quest.configuration.icon }]
            : []),
          ...(info.quest.configuration.name
            ? [{ str: info.quest.configuration.name }, "\n"]
            : []),
          ...(info.quest.configuration.description
            ? typeof info.quest.configuration.description === "string"
              ? [info.quest.configuration.description]
              : info.quest.configuration.description
            : []),
          ...(info.quest.configuration.checklist
            ? [
                ...config.checklistHeader,
                "\n",
                ...Object.entries(info.quest.configuration.checklist).flatMap(
                  (a) => [
                    {
                      icon: info.quest.checklist[info.myId][a[0]]
                        ? config.icons.ifChecklistItemComplete
                        : config.icons.ifChecklistItemIncomplete,
                    },
                    " ",
                    ...(a[1].icon ? [{ icon: a[1].icon }] : []),
                    "\n",
                    ...(a[1].smallDescription
                      ? typeof a[1].smallDescription === "string"
                        ? [a[1].smallDescription]
                        : a[1].smallDescription
                      : []),
                    "\n",
                  ],
                ),
              ]
            : []),
        ]);
      }
    }
    /** Applies UI options and subscribes to quest UI events. */
    export function initialize(confi: Config = {}) {
      if (config !== undefined) {
        Logger.warn("At QuestFramework.QuestUI.initialize: Reinitialization!");
      }
      config = {
        ...defaultConfig,
        ...confi,
        ...(confi.onBoughtMessage
          ? {
              onBoughtMessage: {
                ...defaultConfig.onBoughtMessage,
                ...confi.onBoughtMessage,
              },
            }
          : { onBoughtMessage: defaultConfig.onBoughtMessage }),
        ...(confi.icons
          ? { icons: { ...defaultConfig.icons, ...confi.icons } }
          : { icons: defaultConfig.icons }),
      };

      QuestHandler.events.on("uiUpdated", (info) => {
        if (info.type === "clear") {
          clearUI(info);
        } else {
          updateUI(info);
        }
      });
    }
    export function updateRemoverShopUI(myId: string) {
      api.createShopItemForPlayer(myId, config.shopCategoryKey, `Remover`, {
        image: "fa-x",
        imageColour: "red",
        description: config.removerDescription,
        sortPriority: 100,
        userInput: {
          type: "dropdown",
          shouldResetSelectionOnOptionsChange: true,
          dropdownOptions: [...QuestBackpack.zQuests[myId]]
            .map((a) => {
              const quest = QuestRegistry.get$quest(a);
              if (!quest) return;
              if (quest.configuration.noManualRemove) return;
              return a;
            })
            .filter(Boolean),
        },
      });
    }
    export function onPlayerJoin(myId: string) {
      updateRemoverShopUI(myId);
    }
    /** Handles shop actions for tracking, untracking, completing, or removing a quest. */
    export function onPlayerBoughtShopItem(
      myId: string,
      cat: string,
      key: string,
      item: ShopItem,
      userInput: string,
    ) {
      if (cat === config.shopCategoryKey) {
        if (key === "Remover") {
          // remove
          QuestBackpack.complete(
            myId,
            userInput,
            "manually-killed-requests-no-end",
          );
          return;
        } else {
          if (item.buyButtonText === "Complete")
            QuestBackpack.complete(
              myId,
              userInput,
              "manually-killed-requests-no-end",
            );
          else if (item.buyButtonText === "Track")
            QuestBackpack.focusQuest(myId, item.description[1] as string);
          else QuestBackpack.unfocus(myId, item.description[1] as string);
        }
      }
    }
  }
  /** Per-player assigned quests and active tracking state. */
  export namespace QuestBackpack {
    export const zQuests: Record<PlayerId, Set<string>> = {};
    export const zRequestsNoFocus: Record<PlayerId, Set<string>> = {};
    function isInitialized(myId: string): boolean {
      return (
        JICTreeCheck(
          "QuestBackpack quests not initialized for player",
          zQuests,
          myId,
        ) &&
        JICTreeCheck(
          "QuestBackpack focus requests not initialized for player",
          zRequestsNoFocus,
          myId,
        )
      );
    }

    /** Adds a registered quest to the player's backpack and may focus it. */
    export function assign(myId: string, quest: string) {
      if (!isInitialized(myId)) return;

      if (zQuests[myId].has(quest)) return;
      if (!QuestRegistry.has$id(quest)) {
        Logger.error(
          "QuestBackpack.assign: Attempted assigning a quest that doesn't exist: \"",
          quest,
          '" for player',
          api.getEntityName(myId),
        );
        return;
      }
      zQuests[myId].add(quest);
      attemptFocusQuest(myId);
    }
    /** Makes an assigned quest active and runs its begin lifecycle. */
    export function focusQuest(myId: string, id: string) {
      if (!isInitialized(myId)) return;

      if (!zQuests[myId].has(id)) {
        Logger.warn(
          'QuestBackpack.focusQuest: Attempted to focus quest "',
          id,
          '" Which',
          api.getEntityName(myId),
          "doesn't have",
        );
        return;
      }
      const quest = QuestRegistry.get$quest(id);
      if (!quest) return;
      zRequestsNoFocus[myId].delete(id);
      if (QuestHandler.zActiveQuest[myId]) {
        QuestHandler.zActiveQuest[myId].killQuest(
          myId,
          "manually-killed-requests-no-end",
          true,
          true,
        );
      }
      QuestHandler.zActiveQuest[myId] = quest;
      QuestHandler.zActiveQuest[myId].assign(myId);
    }
    /** Focuses the first assigned quest not explicitly left unfocused. */
    export function attemptFocusQuest(myId: string) {
      if (!isInitialized(myId)) return;
      if (!QuestHandler.zActiveQuest[myId] && zQuests[myId].size > 0) {
        const gen = zQuests[myId].entries();
        let val = gen.next();
        while (!val.done) {
          if (!zRequestsNoFocus[myId].has(val.value)) {
            focusQuest(myId, val.value);
            return;
          }
          val = gen.next();
        }
      }
    }
    /** Subscribes the backpack to quest completion events. */
    export function initialize() {
      QuestHandler.events.on("killQuest", (info) => {
        const myId = info.myId;
        if (info.reason !== "completed") return;
        if (!isInitialized(myId)) return;
        if (!QuestHandler.zActiveQuest[myId]) return;
        if (info.quest === QuestHandler.zActiveQuest[myId]) {
          const id = QuestRegistry.get$id(QuestHandler.zActiveQuest[myId]);
          if (!id) return;
          if (!zQuests[myId].has(id)) return;
          zQuests[myId].delete(id);
          attemptFocusQuest(myId);
        }
      });
    }
    /** Creates the player's assigned-quest and unfocused-quest sets. */
    export function onPlayerJoin(myId: string) {
      zQuests[myId] = new Set();
      zRequestsNoFocus[myId] = new Set();
    }
    /** Deletes the player's backpack state. */
    export function onPlayerLeave(myId: string) {
      delete zQuests[myId];
      delete zRequestsNoFocus[myId];
    }
    /** Stops tracking an assigned quest and prevents automatic refocusing. */
    export function unfocus(myId: string, id: string) {
      if (!isInitialized(myId)) return;
      if (!zQuests[myId].has(id)) return;
      zRequestsNoFocus[myId].add(id);
      const activeQuest = QuestHandler.zActiveQuest[myId];
      if (activeQuest && activeQuest === QuestRegistry.get$quest(id)) {
        activeQuest.killQuest(
          myId,
          "manually-killed-requests-no-end",
          true,
          true,
        );
        delete QuestHandler.zActiveQuest[myId];
      }
      attemptFocusQuest(myId);
    }
    /** Removes an assigned quest, using the requested completion reason if active. */
    export function complete(
      myId: string,
      quest: string,
      result: Exclude<
        QuestHandler.ZEvents["killQuest"]["reason"],
        "prechecked"
      > = "completed",
    ) {
      if (!isInitialized(myId)) return;

      if (!zQuests[myId].has(quest)) {
        Logger.warn(
          'QuestBackpack.complete: Attempted completing quest: "',
          quest,
          '", which the player does not have. (' +
            api.getEntityName(myId) +
            ")",
        );
        return;
      }
      zQuests[myId].delete(quest);
      zRequestsNoFocus[myId].delete(quest);
      const activeQuest = QuestHandler.zActiveQuest[myId];
      if (activeQuest && QuestRegistry.get$quest(quest) === activeQuest) {
        activeQuest.killQuest(myId, result);
        delete QuestHandler.zActiveQuest[myId];
      }
      attemptFocusQuest(myId);
    }
  }
  /** Initializes per-player quest state and quest-shop UI on join. */
  export function onPlayerJoin(myId: string) {
    QuestBackpack.onPlayerJoin(myId);
    QuestUI.onPlayerJoin(myId);
  }
  /** Cleans up backpack and active quest state on leave. */
  export function onPlayerLeave(myId: string) {
    QuestBackpack.onPlayerLeave(myId);
    QuestHandler.onPlayerLeave(myId);
  }
  /**
   * Configures heartbeat hooks and initializes the quest UI.
   * Call {@link QuestBackpack.initialize} once separately to subscribe the
   * player backpack to quest completion events.
   */
  export function init(
    qConfig: QuestHandler.InitializationConfiguration,
    uiConfig?: QuestUI.Config,
  ) {
    QuestHandler.configurate(qConfig);
    QuestUI.initialize(uiConfig);
  }
  /** Forwards a Bloxd shop-purchase event to the quest UI module. */
  export function onPlayerBoughtShopItem(
    myId: string,
    cat: string,
    key: string,
    item: ShopItem,
    userInput: string,
  ) {
    QuestUI.onPlayerBoughtShopItem(myId, cat, key, item, userInput);
  }
  export function plug(cr: CallbackRegistry) {
    cr.add("onPlayerBoughtShopItem", onPlayerBoughtShopItem);
    cr.add("onPlayerJoin", onPlayerJoin, [UIUnited.onPlayerJoin]);
    cr.add("onPlayerLeave", onPlayerLeave);
  }
}
