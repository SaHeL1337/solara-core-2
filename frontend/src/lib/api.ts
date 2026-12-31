import axios from "axios";
import { toast } from "sonner";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
});

export const setupInterceptors = (getToken: () => Promise<string | null>) => {
  const request = api.interceptors.request.use(async (config) => {
    const token = await getToken(); // Gets fresh JWT from Clerk's local cache
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  const response = api.interceptors.response.use(
    (response) => response,
    (error) => {
      // The client owns command failures. Read-only views handle loading
      // errors locally so background polls never interrupt play.
      if (!axios.isCancel(error) && error.config?.method?.toLowerCase() !== "get") {
        const reason = error.response?.data?.error;
        const text =
          typeof reason === "string" && reason.trim()
            ? reason
            : error.response
              ? "Couldn’t complete that order. Please try again."
              : "Connection lost. Check your order before retrying.";
        toast.error(text, { id: "command-error", duration: 5000, closeButton: true });
      }
      return Promise.reject(error);
    },
  );

  return () => {
    api.interceptors.request.eject(request);
    api.interceptors.response.eject(response);
  };
};

export default api;
