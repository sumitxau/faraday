export default defineBackground(() => {
  const enableSidePanelOnActionClick = () => {
    const sidePanelApi = (
      browser as unknown as {
        sidePanel?: {
          setPanelBehavior: (options: { openPanelOnActionClick: boolean }) => Promise<void>;
        };
      }
    ).sidePanel;

    if (sidePanelApi?.setPanelBehavior) {
      sidePanelApi.setPanelBehavior({ openPanelOnActionClick: true }).catch((error: unknown) => {
        console.warn('Faraday: failed to configure side panel behavior', error);
      });
    }
  };

  enableSidePanelOnActionClick();
  browser.runtime.onInstalled.addListener(enableSidePanelOnActionClick);
  browser.runtime.onStartup?.addListener(enableSidePanelOnActionClick);
});
