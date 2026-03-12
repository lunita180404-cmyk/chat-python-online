from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit
from pymongo import MongoClient

# ======================================================================
# SERVIDOR FLASK (BACKEND)
#  Este archivo usa 3 protocolos diferentes.
# 1. HTTP: Solo para mandar el index.html cuando alguien entra a la página.
# 2. WebSockets (Socket.IO): Para el chat de texto en tiempo real.
# 3. WebRTC: Para el video.  Flask NO procesa el video, solo funciona 
#    como un distribuidor que conecta a los clientes entre sí (Señalización).
# ======================================================================

app = Flask(__name__)
# Esta SECRET_KEY encripta la sesión. Si la borran, Flask no arranca por seguridad.
app.config['SECRET_KEY'] = '180404'
socketio = SocketIO(app, cors_allowed_origins="*")

# --- CONEXIÓN A MONGODB ATLAS (EN LA NUBE) ---
# No necesitamos instalar Mongo. 
# Todo se guarda en los servidores de Atlas automáticamente.

URI = "mongodb+srv://Anahi:luna_anahi18@cluster0.bwtzmdi.mongodb.net/?appName=Cluster0"
cliente_mongo = MongoClient(URI)
db = cliente_mongo['chat_python']
coleccion_mensajes = db['mensajes']

# Limpieza automática: Cada que reiniciamos el servidor, borramos el chat viejo
coleccion_mensajes.delete_many({})
print("Base de datos limpiada. Lista para una nueva sesión de chat")

# PROTOCOLO HTTP: Responde a la ruta principal
@app.route('/')
def index():
    return render_template('index.html')

# ==========================================
# 1. EVENTOS DEL CHAT (WEBSOCKETS) Y BASE DE DATOS
# ==========================================
@socketio.on('enviar_mensaje')
def manejar_mensaje(datos):
    print(f"Mensaje de {datos['usuario']}: {datos['texto']}")
    
    # Guardamos en la nube antes de enviarlo a los demás para que quede registro
    coleccion_mensajes.insert_one({
        'usuario': datos['usuario'], 
        'texto': datos['texto']
    })
    
    # broadcast=True significa: "Reenvíalo a todos los conectados"
    emit('nuevo_mensaje', datos, broadcast=True)

# ==========================================
# 2. SEÑALIZACIÓN WEBRTC (LA OPERADORA DE VIDEO)
# ==========================================
@socketio.on('unirse_sala')
def on_join():
    # Cuando alguien entra, avisa a todos los demás (menos a sí mismo) para que empiecen a mandarle su video
    emit('nuevo_usuario_conectado', request.sid, broadcast=True, include_self=False)

@socketio.on('connect')
def al_conectar():
    # Buscamos los últimos 50 mensajes en Mongo y quitamos el ID interno para no generar problemas con Javascript
    historial = list(coleccion_mensajes.find({}, {'_id': 0}).limit(50))
    # Se los mandamos SOLO al usuario que acaba de entrar, no a todos
    emit('historial_mensajes', historial)

#  offer, answer y candidate
# Son los datos de conexión P2P. Flask solo los recibe de un cliente y se los pasa al otro."
@socketio.on('webrtc_offer')
def on_offer(datos):
    emit('webrtc_offer', datos, to=datos['destino'])

@socketio.on('webrtc_answer')
def on_answer(datos):
    emit('webrtc_answer', datos, to=datos['destino'])

@socketio.on('webrtc_ice_candidate')
def on_ice_candidate(datos):
    emit('webrtc_ice_candidate', datos, to=datos['destino'])

if __name__ == '__main__':
    print("Servidor WebRTC y MongoDB iniciando en http://localhost:5000")
    socketio.run(app, host='0.0.0.0', port=5000, debug=True)