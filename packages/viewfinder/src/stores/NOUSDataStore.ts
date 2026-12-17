import { makeAutoObservable } from "mobx";
import {
  EnvironmentActivity,
  Message,
  ProgressStep,
} from "../components/Chat/index";

/** How many agent environment actions to keep on screen. */
const MAX_ENVIRONMENT_ACTIVITY = 5;

/**
 * Chat transcript, plus the live progress of the turn in flight (#989).
 *
 * Progress is held OUTSIDE `messages` on purpose. A turn's steps are
 * scaffolding — worth watching while it runs, noise once the answer lands —
 * whereas messages are the conversation. Keeping them apart means the
 * transcript does not fill with tool calls, and clearing progress cannot
 * disturb history.
 */
class NOUSDataStore {
  private _messages: Message[] = [];
  private _progress: ProgressStep[] = [];
  private _thinking = false;
  private _environmentActivity: EnvironmentActivity[] = [];
  private _activitySeq = 0;

  constructor() {
    makeAutoObservable(this);
  }

  set messages(newMessages: Message[]) {
    this._messages = newMessages;
  }

  get messages() {
    return this._messages;
  }

  get progress() {
    return this._progress;
  }

  /** Whether a turn is in flight — drives the pending indicator. */
  get thinking() {
    return this._thinking;
  }

  /** Recent changes the agent made to the environment (#995). */
  get environmentActivity() {
    return this._environmentActivity;
  }

  /**
   * Record something the agent did to the environment.
   *
   * NOT cleared at the end of a turn, unlike progress. The agent loads on its
   * own initiative, so a change can land between turns or after an answer, and
   * the moment it becomes worth explaining is exactly the moment the user
   * notices their graph moved.
   */
  addEnvironmentActivity = (description: string) => {
    this._activitySeq += 1;
    const entry = { id: this._activitySeq, description };
    this._environmentActivity = [...this._environmentActivity, entry].slice(
      -MAX_ENVIRONMENT_ACTIVITY,
    );
  };

  addMessage = (role: "user" | "assistant", content: string) => {
    // An assistant message takes the turn's steps with it. They describe the
    // work that produced THIS answer, so they belong to it — and attaching
    // them here is what keeps them rendered above it rather than trailing
    // below, which would read as work done after the reply.
    const steps =
      role === "assistant" && this._progress.length
        ? this._progress
        : undefined;

    this._messages = [...this._messages, { role, content, steps }];

    if (steps) {
      this._progress = [];
    }
  };

  addMessages = (newMessages: Message[]) => {
    // check if message already exists first
    if (
      this.messages.some(
        (message) => message.content === newMessages[0].content,
      )
    ) {
      return;
    }
    this.messages = [...this.messages, ...newMessages];
  };

  /** A turn has been sent: drop the previous turn's steps and start waiting. */
  beginTurn = () => {
    this._progress = [];
    this._thinking = true;
  };

  addProgress = (step: ProgressStep) => {
    // Deduplicated by step number, which the emitter guarantees is monotonic
    // from 1. Socket.IO can redeliver, and a repeated step would read as the
    // agent having done the same work twice.
    if (this._progress.some((existing) => existing.step === step.step)) {
      return;
    }
    this._progress = [...this._progress, step].sort((a, b) => a.step - b.step);
    this._thinking = true;
  };

  /**
   * The turn is over, whichever way it ended.
   *
   * Steps are not discarded — `addMessage` has already moved them onto the
   * answer. When a reply is thin or wrong, what the agent actually looked at
   * is the most useful thing on screen, so it stays with the reply rather than
   * being cleared at the moment it becomes interesting.
   */
  endTurn = () => {
    this._thinking = false;
  };

  clearMessages = () => {
    this._messages = [];
    this._progress = [];
    this._thinking = false;
    this._environmentActivity = [];
  };
}

export default NOUSDataStore;
