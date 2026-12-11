import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDJA9LtOxIArJ8fsvqI3Tqhfr_6zGQKrQM",
  authDomain: "calendario-2028d.firebaseapp.com",
  projectId: "calendario-2028d",
  storageBucket: "calendario-2028d.firebasestorage.app",
  messagingSenderId: "78775592075",
  appId: "1:78775592075:web:1e1bc5e97a366f00fde08e"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
