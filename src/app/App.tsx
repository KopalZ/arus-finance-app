import { RouterProvider } from "react-router-dom";
import { AppStateProvider } from "../context/AppStateContext";
import { AuthProvider } from "../context/AuthContext";
import { router } from "./router";

export function App() {
  return (
    <AuthProvider>
      <AppStateProvider>
        <RouterProvider router={router} />
      </AppStateProvider>
    </AuthProvider>
  );
}
