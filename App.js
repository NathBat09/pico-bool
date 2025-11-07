// App.js
// Aplicación React Native (Expo) mínima para conectarse a un periférico
// Bluetooth Low Energy (BLE) por nombre exacto y enviar valores booleanos
// (1 / 0) codificados en base64 a una característica concreta.
import React, { useEffect, useState } from "react";
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  PermissionsAndroid,
  Platform,
} from "react-native";
import { BleManager } from "react-native-ble-plx";
import { Buffer } from "buffer";
global.Buffer = global.Buffer || Buffer; // RN polyfill

// UUID del servicio y característica que utilizamos para escribir el valor
const SERVICE_UUID = "12345678-1234-5678-1234-56789abcdef0";
const CHARACTERISTIC_UUID = "abcdef01-1234-5678-1234-56789abcdef0";

export default function App() {
  const [manager] = useState(() => new BleManager());
  const [device, setDevice] = useState(null);
  const [status, setStatus] = useState("Idle");
  const [scanning, setScanning] = useState(false);

  // user input
  const [targetName, setTargetName] = useState("Pico-Signal");
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    (async () => {
      if (Platform.OS === "android") {
        // En Android 12+ debemos pedir permisos de BLUETOOTH y ubicación
        // antes de poder escanear/conectarnos. Aquí solicitamos permisos
        // necesarios al iniciar la app.
        await PermissionsAndroid.requestMultiple([
          "android.permission.BLUETOOTH_SCAN",
          "android.permission.BLUETOOTH_CONNECT",
          "android.permission.ACCESS_FINE_LOCATION",
        ]);
      }
    })();
    return () => {
      // Cleanup: detenemos cualquier escaneo en curso y destruimos el manager
      try { manager.stopDeviceScan(); } catch {}
      manager.destroy();
    };
  }, []);

  function stopScan() {
    // Detiene el escaneo BLE (si hay uno activo) y actualiza el estado UI
    try { manager.stopDeviceScan(); } catch {}
    setScanning(false);
  }

  function lockName() {
    // Bloquea el nombre para evitar ediciones accidentales mientras se
    // realiza el escaneo/conexión. También detiene cualquier escaneo
    // activo inmediatamente.
    setLocked(true);
    stopScan(); // detener búsqueda inmediatamente
    setStatus(`🔒 Locked name: "${targetName}"`);
  }

  function unlockName() {
    // Permite editar de nuevo el nombre objetivo
    setLocked(false);
    setStatus("Name unlocked. You can edit it now.");
  }

  // EXACT (case-sensitive) name compare
  function isExactName(dev, exact) {
    // Comparación estricta (case-sensitive) del nombre del dispositivo.
    // Devuelve true sólo si `dev.name` existe y es exactamente igual a
    // `exact` —esto evita emparejamientos por prefijo o insensibles a mayúsculas.
    if (!dev || !exact) return false;
    return (dev.name || "") === exact; // igualdad estricta
  }

  async function scanAndConnect() {
    if (!locked) {
      setStatus("Lock the name first to avoid unintended connects.");
      return;
    }
    if (!targetName.trim()) {
      setStatus("Type a device name, then Lock it.");
      return;
    }
    if (device) {
      setStatus("Already connected.");
      return;
    }

    setScanning(true);
    setStatus(`🔍 Scanning for EXACT name: "${targetName}"`);

    manager.startDeviceScan(null, { allowDuplicates: false }, async (error, dev) => {
      if (error) {
        setStatus("Scan error: " + error.message);
        setScanning(false);
        return;
      }
      if (!dev) return;

      if (isExactName(dev, targetName)) {
        // Found an exact match: stop immediately and connect
        stopScan();
        setStatus(`Connecting to ${dev.name}...`);
        try {
          const d = await dev.connect();
          await d.discoverAllServicesAndCharacteristics();
          setDevice(d);
          setStatus(`✅ Connected: ${d.name}`);
        } catch (e) {
          setStatus("Connection error: " + e.message);
        }
      }
    });

    // safety stop after 12s
    setTimeout(() => {
      // Parada de seguridad: si tras 12s no se ha conectado, se detiene
      // el escaneo y se informa al usuario.
      if (scanning && !device) {
        stopScan();
        setStatus(`No device named "${targetName}" found.`);
      }
    }, 12000);
  }

  async function disconnect() {
    try {
      // Cancela la conexión activa (si existe) y limpia el estado
      if (device) {
        setStatus("Disconnecting...");
        await device.cancelConnection();
        setDevice(null);
        setStatus("🔌 Disconnected");
      }
    } catch (e) {
      setStatus("Disconnect error: " + e.message);
    }
  }

  async function send(val) {
    if (!device) {
      setStatus("⚠️ Not connected. Scan first.");
      return;
    }
    try {
      // Construye payload: '1' para TRUE, '0' para FALSE, codificado en base64
      const payload = Buffer.from(val ? "1" : "0").toString("base64");
      // Intentamos escribir con respuesta; si falla (por ejemplo el
      // periférico no soporta writeWithResponse) intentamos sin respuesta.
      try {
        await device.writeCharacteristicWithResponseForService(
          SERVICE_UUID,
          CHARACTERISTIC_UUID,
          payload
        );
      } catch {
        await device.writeCharacteristicWithoutResponseForService(
          SERVICE_UUID,
          CHARACTERISTIC_UUID,
          payload
        );
      }
      setStatus(`📡 Sent: ${val ? "TRUE" : "FALSE"}`);
    } catch (e) {
      setStatus("Send failed: " + e.message);
    }
  }

  return (
    <SafeAreaView style={s.container}>
      <Text style={s.header}>Pico Bool (Bluetooth)</Text>

      <View style={s.card}>
        {/* Campo para introducir el nombre exacto del dispositivo BLE */}
        <Text style={s.label}>Exact device name</Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <TextInput
            style={[s.input, locked && s.inputDisabled]}
            placeholder='e.g. Pico-Signal'
            value={targetName}
            onChangeText={setTargetName}
            editable={!locked}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {locked ? (
            <Pressable style={[s.smallBtn, s.neutral]} onPress={unlockName}>
              <Text style={s.smallBtnText}>Unlock</Text>
            </Pressable>
          ) : (
            <Pressable style={[s.smallBtn, s.primary]} onPress={lockName}>
              <Text style={s.smallBtnText}>Lock</Text>
            </Pressable>
          )}
        </View>

        <View style={s.actionsRow}>
          <Pressable
            style={[s.btn, s.primary, (!locked || scanning) && s.btnDisabled]}
            onPress={scanAndConnect}
            disabled={!locked || scanning}
          >
            <Text style={s.btnText}>{scanning ? "Scanning..." : "Scan & Connect"}</Text>
          </Pressable>

          <Pressable
            style={[s.btn, s.warn, !scanning && s.btnDisabled]}
            onPress={stopScan}
            disabled={!scanning}
          >
            <Text style={s.btnText}>Stop Scan</Text>
          </Pressable>
        </View>

        <View style={s.actionsRow}>
          {/* Botones para enviar TRUE (1) / FALSE (0) al periférico */}
          <Pressable style={[s.btn, s.good]} onPress={() => send(1)}>
            <Text style={s.btnText}>Send TRUE</Text>
          </Pressable>
          <Pressable style={[s.btn, s.danger]} onPress={() => send(0)}>
            <Text style={s.btnText}>Send FALSE</Text>
          </Pressable>
        </View>

        <View style={s.actionsRow}>
          <Pressable
            style={[s.btn, device ? s.neutral : s.btnDisabled]}
            onPress={disconnect}
            disabled={!device}
          >
            <Text style={s.btnText}>Disconnect</Text>
          </Pressable>
        </View>

        <View style={s.pill}>
          <Text style={s.pillText}>{status}</Text>
        </View>

        <Text style={s.hint}>
          Exact, case-sensitive match. Lock the name first to avoid unintended connections.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: "#f6f7fb" },
  header: { fontSize: 22, fontWeight: "700", marginBottom: 12 },
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
    gap: 12,
  },
  label: { fontSize: 14, color: "#555" },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#d9dbe1",
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#fcfdff",
  },
  inputDisabled: { backgroundColor: "#f1f3f8", color: "#666" },
  actionsRow: { flexDirection: "row", gap: 12 },
  btn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: "white", fontSize: 15, fontWeight: "700" },
  smallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  smallBtnText: { color: "white", fontSize: 14, fontWeight: "700" },
  primary: { backgroundColor: "#1565c0" },
  warn: { backgroundColor: "#6d4c41" },
  good: { backgroundColor: "#2e7d32" },
  danger: { backgroundColor: "#c62828" },
  neutral: { backgroundColor: "#607d8b" },
  btnDisabled: { opacity: 0.45 },
  pill: {
    alignSelf: "flex-start",
    backgroundColor: "#eef2ff",
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginTop: 2,
  },
  pillText: { color: "#233876", fontSize: 13, fontWeight: "600" },
  hint: { color: "#666", fontSize: 12, marginTop: 6 },
});
