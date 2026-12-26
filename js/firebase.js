// js/firebase.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore,
  enableIndexedDbPersistence
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCAlgpK1ewMb3hU0426W13hZJh7viLj2XA",
  authDomain: "wallet-by-issa.firebaseapp.com",
  projectId: "wallet-by-issa",
  storageBucket: "wallet-by-issa.firebasestorage.app",
  messagingSenderId: "677117933120",
  appId: "1:677117933120:web:a2dd4bba7d824b3e9f51a5"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

enableIndexedDbPersistence(db).catch((err) => {
  if (err.code !== "failed-precondition") {
    console.warn("Persistence notice:", err.code);
  }
});
