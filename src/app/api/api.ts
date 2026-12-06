import { message } from "antd";
import { ILoginResponse, IUser } from "../../auth/types/loginTypes";
import { userApi } from "./userApi";
import { setRoleId, setToken } from "../features/userSlice";
import { baseQueryWithReAuth } from "../slice/baseQuery";
import notification from "../../common/utils/Notification";
import { createApi } from "@reduxjs/toolkit/dist/query/react";

/** A successful sign-in (normal, or right after setting the first password). */
const signedIn = async (dispatch: any, data: ILoginResponse<IUser>) => {
  dispatch(setToken(data?.data?.token!));
  dispatch(setRoleId(data.data?.role?.role_id!));
  await dispatch(userApi.endpoints.getMe.initiate());
  message.success("Successfully logged in!");
  localStorage.setItem("theme", "defaultTheme");
};

export const api = createApi({
  reducerPath: "Inventory_Api",
  baseQuery: baseQueryWithReAuth,
  // keepUnusedDataFor: expire.default,
  endpoints: (builder) => ({
    login: builder.mutation<
      ILoginResponse<IUser>,
      { id: string; password: string }
    >({
      query: (body) => ({
        url: "/authentication/login",
        method: "POST",
        body: body,
        credentials: "include",
      }),

      onQueryStarted: async (_arg, { dispatch, queryFulfilled }) => {
        try {
          const { data } = await queryFulfilled;
          await signedIn(dispatch, data);
        } catch (err: any) {
          // first sign-in with the default password: the login page opens "Set your password" instead
          if (err?.error?.status === 403 && err?.error?.data?.code === "password_setup_required") return;
          notification("error", (err?.error?.data?.message as string) || "Something went wrong!");
        }
      },
    }),

    // First sign-in, step 1: e-mail a 6-digit code (setup_token comes from the 403 login answer).
    firstLoginSendOtp: builder.mutation<{ success: boolean; message: string; data?: { email: string; minutes: number } }, { setup_token: string }>({
      query: (body) => ({ url: "/authentication/first-login/send-otp", method: "POST", body }),
    }),

    // Step 2: the code + the new password; signs in like a normal login. No code for an account with
    // no e-mail (the 403 login answer says code_required: false).
    firstLoginComplete: builder.mutation<ILoginResponse<IUser>, { setup_token: string; otp?: string; new_password: string }>({
      query: (body) => ({ url: "/authentication/first-login/complete", method: "POST", body, credentials: "include" }),
      onQueryStarted: async (_arg, { dispatch, queryFulfilled }) => {
        try {
          const { data } = await queryFulfilled;
          await signedIn(dispatch, data);
        } catch {
          /* the dialog shows the error */
        }
      },
    }),
  }),
  tagTypes: [
    "chat_inbox",
    "chat_conversation",
    "chat_unread",
    "chat_messages",
    "chat_calls",
    "slaConfig",
    "User",
    "company-document",
    "restaurant-facilities",
    "representative",
    "Admin",
    "member",
    "payroll",
    "complex",
    "employee",
    "accounts",
    "event",
    "s-event",
    "balance",
    "profile",
    "leave",
    "s-emp",
    "journal",
    "meeting",
    "resource",
    "notification",
    "accountHead",
    "money-receipt",
    "invoice",
    "clientLedger",
    "permission",
    "user",
    "advanceReturn",
    "expense-sub-head",
    "expense-head",
    "list",
    "accounts",
    "dashboardProfitLoss",
    "expense",
    "service",
    "asset",
    "dashboardTypes",
    "unit",
    "CTC",
    "license",
    "Location",
    "category",
    "assign-category",
    "ticket",
    "Task",
    "Task-Category",
    "Emp-Database",
    "Asset-Report",
    "vendor",
  ],
});

export const { useLoginMutation, useFirstLoginSendOtpMutation, useFirstLoginCompleteMutation } = api;
