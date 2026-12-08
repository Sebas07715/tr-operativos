# Módulo 2 · Operativos de esterilización y chipeo

Backend y frontend web del Módulo 2 para la gestión de operativos de esterilización y chipeo, inscripciones, cancelaciones, registro de inasistencias, bloqueos y procedimientos clínicos.

# Estructura del proyecto

- src/: servidor Express, rutas, modelos de Mongoose, servicios y middlewares.
- public/: interfaz web.
- tests/: pruebas automatizadas.
- scripts/: scripts de soporte.
- 'package.json': dependencias y comandos npm del proyecto.

# Instalación y ejecución local
1. Clonar el repositorio:

git clone https://github.com/Sebas07715/tr-operativos.git

2. Si ocurren errores para clonar el repositorio es porque no se tiene instalado git:
-Para verificar en la terminal s quedo instalado dentro de Visual Studio sino cerrar la pagina y volver a probar.
git -v

- Enlace para instalar git:
http://git-scm.com/install/windows

Si no se reconoce node instalar preferiblemente una versión desde 20.0.0 LTS hacia adelante.
https://nodejs.org/es/download

3. Verificar si se está dentro de tr-operativos:

\Users\usuario\Downloads\nucleo-tr-local\tr-operativos>

- Si no, utilizar:

cd tr-operativos

5. Crear el archivo .env en la raíz del proyecto con las variables de entorno y dentro colocar el siguiente fragmento de codigo: 
'''
PORT=4000
NUCLEO_URL=https://nucleo-tr.onrender.com
M1_URL=https://nucleo-tr.onrender.com
MONGODB_URI=mongodb+srv://Onredner:i551oDOHhtsx0txA@tr-operativos.weaxcby.mongodb.net/y
'''

6. Por ultimo para instalar dependencias y arrancar el servidor utilizar:

npm install
npm start

7. Para verlo directo en línea sin instalar nada, entra a Render:

https://tr-operativos.onrender.com/