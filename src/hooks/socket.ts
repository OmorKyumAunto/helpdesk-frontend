import { io } from "socket.io-client";
import { socket_url } from "../app/slice/baseQuery";
import { TOKEN } from "../helper/constant";

/* The one live connection per tab (chat, online status, voice calls). It is opened by
   ChatProviders once someone is signed in. The login token is read again on every
   (re)connect, so a fresh login is picked up without reloading. */
export const socket = io(socket_url, {
  autoConnect: false,
  auth: (cb) => cb({ token: localStorage.getItem(TOKEN) || "", client: "web" }),
});
