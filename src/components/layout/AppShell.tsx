import { useEffect } from 'react';
import { Lock } from 'lucide-react';
import { useAccounts } from '../../hooks/useAccounts';
import { useAppUpdate } from '../../hooks/useAppUpdate';
import { useAutoLock } from '../../hooks/useAutoLock';
import { useAutoSync } from '../../hooks/useAutoSync';
import { useBackClose } from '../../hooks/useBackClose';
import { useTheme } from '../../hooks/useTheme';
import { useTransactionLoader } from '../../hooks/useTransactions';
import { freeStorage } from '../../lib/otherCopies';
import { isSyncConfigured } from '../../sync/client';
import {
  mayLeave,
  reportLoadFailure,
  showError,
  useAppStore,
  type TabId,
} from '../../store/useAppStore';
import AccountsScreen from '../accounts/AccountsScreen';
import CategoriesScreen from '../categories/CategoriesScreen';
import ErrorBoundary from '../common/ErrorBoundary';
import Fab from '../common/Fab';
import DashboardScreen from '../dashboard/DashboardScreen';
import ImportScreen from '../import/ImportScreen';
import RecurringScreen from '../recurring/RecurringScreen';
import SettingsScreen from '../settings/SettingsScreen';
import SetupPassphraseScreen from '../lock/SetupPassphraseScreen';
import StarterSetupScreen from '../onboarding/StarterSetupScreen';
import UnlockScreen from '../lock/UnlockScreen';
import TransactionForm from '../transactions/TransactionForm';
import TransactionsScreen from '../transactions/TransactionsScreen';
import ErrorNotice from './ErrorNotice';
import MoreScreen from './MoreScreen';
import StartScreen from './StartScreen';
import SyncBadge from './SyncBadge';
import SyncNotice from './SyncNotice';
import TabBar from './TabBar';
import Toast from './Toast';

/** Quick-add is only offered where a transaction is the obvious next action. */
const FAB_TABS = ['dashboard', 'transactions', 'accounts'];

/** Reading what is saved normally takes a fraction of this. */
const STALLED_MS = 2000;

export default function AppShell() {
  const lockStatus = useAppStore((s) => s.lockStatus);
  const init = useAppStore((s) => s.init);
  const lock = useAppStore((s) => s.lock);
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const accounts = useAccounts();
  const accountsLoaded = useAppStore((s) => s.accounts !== null);
  const quickAddOpen = useAppStore((s) => s.quickAddOpen);
  const openQuickAdd = useAppStore((s) => s.openQuickAdd);
  const closeQuickAdd = useAppStore((s) => s.closeQuickAdd);
  const needsOnboarding = useAppStore((s) => s.needsOnboarding);
  const loadFailed = useAppStore((s) => s.loadFailed);

  useEffect(() => {
    if (lockStatus === 'loading' && !loadFailed) init().catch(reportLoadFailure);
  }, [lockStatus, init, loadFailed]);

  // A read that doesn't come back means another copy of the app is in the way.
  const reading = useAppStore(
    (s) =>
      !s.loadFailed &&
      (s.lockStatus === 'loading' || (s.lockStatus === 'unlocked' && s.transactions === null)),
  );
  useEffect(() => {
    if (!reading) return;
    const timer = window.setInterval(() => void freeStorage(), STALLED_MS);
    return () => window.clearInterval(timer);
  }, [reading]);

  // Fetch the code kept out of the first load as soon as the lock screen is up.
  // Waiting until it's needed is risky: an app update deletes the old files.
  const started = lockStatus !== 'loading';
  useEffect(() => {
    if (!started) return;
    import('../dashboard/CategoryPie').catch(() => {});
    if (!isSyncConfigured()) return;
    Promise.all([
      import('@supabase/supabase-js'),
      import('../../sync/deviceId'),
      import('../../sync/gateway'),
      import('../../sync/vaultCrypto'),
      import('../../sync/vaultSync'),
    ]).catch(() => {});
  }, [started]);

  // The safety net for any action whose failure nothing else handles.
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => showError(e.reason);
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, []);

  // Back/forward: show the screen recorded on the history entry we land on.
  useEffect(() => {
    // Screens set their own scroll position (see useKeepScroll and below).
    history.scrollRestoration = 'manual';
    // Align the current entry with the app (a reload restores stale state).
    history.replaceState({ tab: useAppStore.getState().activeTab }, '');
    const onPop = (e: PopStateEvent) => {
      const tab = (e.state as { tab?: TabId } | null)?.tab ?? 'dashboard';
      useAppStore.setState({ activeTab: tab });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // A new screen starts at its top, and screen readers and keyboards from its content.
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [activeTab]);

  useAppUpdate();
  useAutoLock();
  useAutoSync();
  useTransactionLoader();
  useTheme();
  useBackClose(quickAddOpen, closeQuickAdd);

  if (lockStatus !== 'unlocked' || needsOnboarding) {
    return (
      <>
        <ErrorNotice />
        {lockStatus === 'loading' && !loadFailed && <StartScreen />}
        {lockStatus === 'uninitialized' && <SetupPassphraseScreen />}
        {lockStatus === 'locked' && <UnlockScreen />}
        {lockStatus === 'unlocked' && <StarterSetupScreen />}
      </>
    );
  }

  const adding = quickAddOpen && accounts.length > 0;

  function onQuickAdd() {
    // There is nothing to log to yet; Transactions explains what to do first.
    if (accountsLoaded && accounts.length === 0) setActiveTab('transactions');
    else openQuickAdd();
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <h1>Budget Tracker</h1>
        <div className="header-actions">
          <SyncBadge />
          <button
            className="icon-btn"
            aria-label="Lock"
            onClick={() => {
              if (mayLeave()) lock();
            }}
          >
            <Lock size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      <main className="app-main" id="main" tabIndex={-1}>
        <ErrorNotice />
        <SyncNotice />
        <ErrorBoundary key={activeTab}>
          {adding && <TransactionForm accounts={accounts} onDone={closeQuickAdd} />}
          {/* Hidden, not removed: closing the form returns to it as it was left. */}
          <div hidden={adding}>
            {activeTab === 'dashboard' && <DashboardScreen />}
            {activeTab === 'transactions' && <TransactionsScreen />}
            {activeTab === 'accounts' && <AccountsScreen />}
            {activeTab === 'categories' && <CategoriesScreen />}
            {activeTab === 'more' && <MoreScreen />}
            {activeTab === 'recurring' && <RecurringScreen />}
            {activeTab === 'import' && <ImportScreen />}
            {activeTab === 'settings' && <SettingsScreen />}
          </div>
        </ErrorBoundary>
      </main>
      {!adding && FAB_TABS.includes(activeTab) && (
        <Fab label="Quick add transaction" onClick={onQuickAdd} />
      )}
      <Toast />
      <TabBar />
    </>
  );
}
