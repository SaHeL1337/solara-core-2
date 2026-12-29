import { cloneElement } from "react";

// The test context supplies a fresh, session-scoped opaque credential.
// All registration, state, permissions and orders still go through Express.
const token = sessionStorage.getItem("test-session");
const getToken = async () => token;
export const ClerkProvider = ({ children }) => children;
export const useAuth = () => ({ isLoaded: true, isSignedIn: !!token, getToken });
export const useUser = () => ({ user: token ? { id: "local-player" } : null });
export const SignedIn = ({ children }) => (token ? children : null);
export const SignedOut = ({ children }) => (token ? null : children);
export const SignInButton = ({ children }) => children;
export const SignUpButton = SignInButton;
export const RedirectToSignIn = () => null;
export const SignOutButton = ({ children, signOutCallback }) =>
  cloneElement(children, {
    onClick() {
      sessionStorage.removeItem("test-session");
      signOutCallback();
    },
  });
