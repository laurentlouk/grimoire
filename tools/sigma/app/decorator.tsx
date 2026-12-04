import {
  Component,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  Dimensions,
  PixelRatio,
  Platform,
  StatusBar,
  View,
} from "react-native";
import { addons } from "storybook/internal/preview-api";
import type { Decorator } from "@storybook/react";
import { collectTree } from "./collector";
import {
  configOf,
  createConfigStore,
  type ConfigStore,
  type RuntimeConfig,
} from "./config";
import { resolveCurrentFiber } from "./fiber";
import type { StoryGuard } from "./guard";
import { appRootFiber, remoteImageUris } from "./issues";
import { measureHostFiber } from "./measure";
import {
  COLLECT_EVENT,
  CONFIGURE_EVENT,
  CONFIGURED_EVENT,
  MOTION_DONE_EVENT,
  MOTION_EVENT,
  TREE_EVENT,
  type CollectRequest,
  type ConfigureRequest,
  type ConfiguredResponse,
  type MotionRequest,
  type MotionResponse,
  type TreeResponse,
} from "./protocol";
import { fiberOfRef } from "./root-fiber";
import type { CollectedTree, DeclaredParameters, StoryIssues } from "./types";

// Packages a React Native app may not have. Each is an optional dependency
// (a `require` inside `try`, which Metro bundles as optional): when one is
// absent, its feature is left out and the capture goes on.

/** Reanimated: animations it drives jump to their end state. */
type Reanimated = {
  ReduceMotion: { Always: unknown; Never: unknown };
  ReducedMotionConfig: ComponentType<{ mode: unknown }>;
};
let reanimated: Reanimated | null = null;
try {
  reanimated = require("react-native-reanimated") as Reanimated;
} catch {
  reanimated = null;
}

/** react-native-safe-area-context: a component is kept inside the safe area. */
type SafeArea = { useSafeAreaInsets: () => { top: number; bottom: number } };
let safeArea: SafeArea | null = null;
try {
  safeArea = require("react-native-safe-area-context") as SafeArea;
} catch {
  safeArea = null;
}

const NO_INSETS = { top: 0, bottom: 0 };
/** Stable per bundle: the module is there or not, so the hook order never changes. */
const useInsets = (): { top: number; bottom: number } =>
  safeArea ? safeArea.useSafeAreaInsets() : NO_INSETS;

export const ROOT_TEST_ID = "sigma-root";

const appPlatform = (): "ios" | "android" =>
  Platform.OS === "ios" ? "ios" : "android";

/** Stories that render outside their own root set `parameters.canvas.portal`. */
type CanvasParameters = {
  canvas?: { portal?: boolean };
  designCanvas?: Record<string, unknown>;
};

/**
 * `parameters.designCanvas`: the reasons that are text, and `motion` as the
 * story wrote it (the runner checks it, so a bad value is named there).
 */
const declaredOf = (
  parameters: CanvasParameters | undefined,
): DeclaredParameters => {
  const { skip, expectEmpty, motion } = parameters?.designCanvas ?? {};
  return {
    ...(typeof skip === "string" && skip !== "" ? { skip } : {}),
    ...(typeof expectEmpty === "string" && expectEmpty !== ""
      ? { expectEmpty }
      : {}),
    ...(motion !== undefined ? { motion } : {}),
  };
};

const collectStoryTree = async (
  root: unknown,
  storyId: string,
  portal: boolean,
  assetHosts: readonly string[],
): Promise<{ tree: CollectedTree; remoteImages: string[] }> => {
  const handle = resolveCurrentFiber(fiberOfRef(root));
  const start = portal ? appRootFiber(handle) : handle;
  const window = Dimensions.get("window");
  return {
    remoteImages: remoteImageUris(start, assetHosts),
    tree: {
      storyId,
      platform: appPlatform(),
      window: {
        width: window.width,
        height: window.height,
        scale: PixelRatio.get(),
        fontScale: PixelRatio.getFontScale(),
      },
      root: await collectTree(start, {
        measure: measureHostFiber,
        hiddenOwners: ["StoryBoundary"],
        assetHosts,
      }),
    },
  };
};

/**
 * Catches an error thrown while the story renders, so the root (and with it
 * the runner's request) stays alive and the failure can be named.
 */
class StoryBoundary extends Component<
  { onError: (message: string) => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    this.props.onError(error.message);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Where a screen reads the system's Reduce Motion setting (`AccessibilityInfo`). */
type ReduceMotionTarget = { isReduceMotionEnabled: () => Promise<boolean> };

/**
 * The system's Reduce Motion reads as on, like Reanimated's reduced motion:
 * motion that JS drives (a timer, a looping image) and that honours the
 * setting holds still too. Off only while a clip records.
 */
const reportReduceMotion = (target: ReduceMotionTarget) => {
  let reduced = true;
  target.isReduceMotionEnabled = () => Promise.resolve(reduced);
  return {
    set: (on: boolean) => {
      reduced = on;
    },
  };
};

type ReduceMotionReport = ReturnType<typeof reportReduceMotion>;

/**
 * How a story sits on the phone. A whole screen is shown as the phone shows
 * it: edge to edge, with the system status bar. An edge-to-edge story (a
 * template) lays out a full screen and handles the safe area itself, so it is
 * edge to edge too, without the bar. Anything else is a component: no status
 * bar, and kept inside the safe area so nothing of the OS (status bar area,
 * Android's gesture bar) overlaps it. The runner names the title prefixes of
 * the first two (`sigma/configure`); until it does, every story is a component.
 */
type Framing = "screen" | "edge-to-edge" | "component";

const framingOf = (title: string | undefined, config: RuntimeConfig): Framing => {
  const startsWithAny = (prefixes: readonly string[]) =>
    title !== undefined && prefixes.some((prefix) => title.startsWith(prefix));
  if (startsWithAny(config.screenTitles)) return "screen";
  if (startsWithAny(config.edgeToEdgeTitles)) return "edge-to-edge";
  return "component";
};

const CanvasRoot = ({
  storyId,
  title,
  config,
  guard,
  portal,
  declared,
  reduceMotion,
  children,
}: {
  storyId: string;
  title: string | undefined;
  config: ConfigStore;
  guard: StoryGuard | null;
  portal: boolean;
  declared: DeclaredParameters;
  reduceMotion: ReduceMotionReport;
  children: ReactNode;
}) => {
  const insets = useInsets();
  const framing = framingOf(title, useSyncExternalStore(config.subscribe, config.get));
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const threw = useRef<string | null>(null);
  // Motion is switched on for one story at a time, by the runner, to record
  // its clip. Each switch mounts the story again, so animations start from zero.
  const [motion, setMotion] = useState<{
    storyId: string;
    on: boolean;
    epoch: number;
    requestId: string | null;
  }>({ storyId, on: false, epoch: 0, requestId: null });
  const motionOn = motion.on && motion.storyId === storyId;
  // During render, before the story mounts (again) and asks for the setting.
  reduceMotion.set(!motionOn);
  const declaredNow = useRef(declared);
  // After each commit, so a collect request always reads the latest parameters.
  useEffect(() => {
    declaredNow.current = declared;
  });
  // During render, before the story's own components run: calls they make
  // belong to this story.
  guard?.setStory(storyId);

  useEffect(() => {
    const channel = addons.getChannel();
    const onConfigure = (request: ConfigureRequest) => {
      config.set(configOf(request));
      channel.emit(CONFIGURED_EVENT, {
        requestId: request.requestId,
        platform: appPlatform(),
      } satisfies ConfiguredResponse);
    };
    channel.on(CONFIGURE_EVENT, onConfigure);
    return () => channel.off(CONFIGURE_EVENT, onConfigure);
  }, [config]);

  useEffect(() => {
    const channel = addons.getChannel();
    const onCollect = async (request: CollectRequest) => {
      if (request.storyId !== storyId || request.platform !== appPlatform()) {
        return;
      }
      if (request.paramsOnly) {
        channel.emit(TREE_EVENT, {
          requestId: request.requestId,
          treeJson: null,
          issues: { network: [], remoteImages: [], threw: null },
          designCanvas: declaredNow.current,
        } satisfies TreeResponse);
        return;
      }
      const network = guard?.calls(storyId) ?? [];
      const uncaught = guard?.errors(storyId)[0] ?? null;
      const failure = threw.current ?? uncaught;
      const issues: StoryIssues = {
        network,
        remoteImages: [],
        threw: failure,
      };
      const response: TreeResponse = await (
        failure === null
          ? collectStoryTree(rootRef.current, storyId, portal, config.get().assetHosts)
          : Promise.resolve(null)
      ).then(
        (collected) => ({
          designCanvas: declaredNow.current,
          requestId: request.requestId,
          treeJson: collected ? JSON.stringify(collected.tree) : null,
          issues: collected
            ? { ...issues, remoteImages: collected.remoteImages }
            : issues,
        }),
        (error: unknown) => ({
          requestId: request.requestId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      channel.emit(TREE_EVENT, response);
    };
    channel.on(COLLECT_EVENT, onCollect);
    return () => channel.off(COLLECT_EVENT, onCollect);
  }, [storyId, guard, portal, config]);

  useEffect(() => {
    const channel = addons.getChannel();
    const onMotion = (request: MotionRequest) => {
      if (request.storyId !== storyId || request.platform !== appPlatform()) {
        return;
      }
      setMotion((previous) => ({
        storyId,
        on: request.on,
        epoch: previous.epoch + 1,
        requestId: request.requestId,
      }));
    };
    channel.on(MOTION_EVENT, onMotion);
    return () => channel.off(MOTION_EVENT, onMotion);
  }, [storyId]);

  // After the commit that mounted the story again (its own effects have run,
  // so its animations have started): the runner may now record.
  useEffect(() => {
    if (motion.requestId === null) return;
    addons.getChannel().emit(MOTION_DONE_EVENT, {
      requestId: motion.requestId,
    } satisfies MotionResponse);
  }, [motion.epoch, motion.requestId]);

  return (
    <View
      ref={rootRef}
      collapsable={false}
      testID={ROOT_TEST_ID}
      style={
        framing === "component"
          ? { flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }
          : { flex: 1 }
      }
    >
      {/* Animations jump to their end state, so a capture is not mid-motion;
          only while a clip is recorded do they run. */}
      {reanimated ? (
        <reanimated.ReducedMotionConfig
          mode={
            motionOn ? reanimated.ReduceMotion.Never : reanimated.ReduceMotion.Always
          }
        />
      ) : null}
      <StatusBar hidden={framing !== "screen"} />
      <StoryBoundary
        key={motion.epoch}
        onError={(message) => {
          threw.current = message;
        }}
      >
        {children}
      </StoryBoundary>
    </View>
  );
};

/**
 * Sigma's Storybook decorator. The app adds it only when its optional require
 * found the runtime, which is only in a capture run. It answers the runner's
 * collect request with the element tree under the story root, plus what went
 * wrong while it rendered (an error, blocked network calls, remote images). It
 * forces reduced motion (Reanimated's, and the system Reduce Motion setting as
 * screens read it) and frames each story as the runner's config says.
 */
export const createDecorator = (
  guard: StoryGuard | null = null,
  accessibility: ReduceMotionTarget = AccessibilityInfo,
): Decorator => {
  const reduceMotion = reportReduceMotion(accessibility);
  const config = createConfigStore();
  const sigmaDecorator: Decorator = (Story, { id, title, parameters }) => (
    <CanvasRoot
      storyId={id}
      title={title}
      config={config}
      guard={guard}
      portal={
        (parameters as CanvasParameters | undefined)?.canvas?.portal === true
      }
      declared={declaredOf(parameters as CanvasParameters | undefined)}
      reduceMotion={reduceMotion}
    >
      <Story />
    </CanvasRoot>
  );
  return sigmaDecorator;
};
