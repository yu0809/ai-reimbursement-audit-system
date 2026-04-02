import { config } from './config.js';
import { createAppServer } from './app.js';

const server = createAppServer();
const maxPortAttempts = 30;

function listen() {
  let port = config.port;

  const tryListen = () => {
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && port - config.port < maxPortAttempts - 1) {
        if (config.isProduction) {
          console.error(
            `端口 ${port} 已被占用。生产环境请释放该端口或设置环境变量 PORT 为其他端口。`
          );
          process.exit(1);
        }
        port += 1;
        tryListen();
        return;
      }
      console.error(err);
      process.exit(1);
    });

    server.listen(port, config.host, () => {
      console.log(`AI reimbursement system listening on http://${config.host}:${port}`);
      if (port !== config.port) {
        console.warn(`提示: 端口 ${config.port} 已被占用，已改用 ${port}`);
      }
    });
  };

  tryListen();
}

listen();
