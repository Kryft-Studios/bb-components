import { nundef } from "./_helpers";
import { BloxdColors } from "./BloxdColors";

/** Configurable logging helpers that report through the Bloxd runtime. */
export namespace Logger {
  /** Selectively silences each logging level. */
  export type SilenceOptions = {
    warn?: boolean;
    error?: boolean;
    logs?: boolean;
  };

  /** Logger behavior. Message logs can be broadcast in-game instead of local output. */
  export type Configuration = {
    messageLogs?: boolean;
    silence?: SilenceOptions;
  };

  type IConfiguration = Required<Configuration> & {
    silence: Required<SilenceOptions>;
  };

  const config: IConfiguration = {
    messageLogs: false,
    silence: {
      warn: true,
      logs: true,
      error: false,
    },
  };

  function getTrace(): string {
    try {
      // @ts-expect-error Intentional invalid call to obtain a runtime stack trace.
      api.sendMessage();
    } catch (e) {
      if (e instanceof Error && e.stack) {
        return e.stack.split("\n").slice(1).join("\n");
      }

      return String(e);
    }

    return "\tat ??";
  }

  function broadcast(colour: string, ...args: any[]) {
    api.broadcastMessage(args.join(" "), { colour });
  }

  /** Logs a message to the console or, when configured, broadcasts it in-game. */
  export function log(...args: any[]) {
    if (config.silence.logs) return;

    if (config.messageLogs) {
      broadcast(BloxdColors.system, ...args);
    } else {
      //@ts-ignore
      console.log(...args);
    }
  }

  /** Broadcasts an error and stack trace unless error logging is silenced. */
  export function error(...args: any[]) {
    if (config.silence.error) return;

    broadcast(BloxdColors.error, ...args, "\n", getTrace());
  }

  /** Broadcasts a warning unless warning logging is silenced. */
  export function warn(...args: any[]) {
    if (config.silence.warn) return;

    broadcast(BloxdColors.yellowUiText, ...args);
  }

  /** Converts an unknown thrown value to a readable string. */
  export function errorToString(e: unknown){
    return typeof e !== "object" ? e+ "" : "stack" in e ? e.stack as string : e + ""
  }

  /** Updates the logger configuration; omitted settings retain their current values. */
  export function configurate(cfg: Configuration) {
    if (!nundef(cfg.messageLogs)) {
      config.messageLogs = cfg.messageLogs;
    }

    if (!nundef(cfg.silence)) {
      if (!nundef(cfg.silence.warn)) {
        config.silence.warn = cfg.silence.warn;
      }

      if (!nundef(cfg.silence.error)) {
        config.silence.error = cfg.silence.error;
      }

      if (!nundef(cfg.silence.logs)) {
        config.silence.logs = cfg.silence.logs;
      }
    }
  }
}