import { useToast } from "@/hooks/use-toast"
import { PlayerFeedback } from "./player-feedback"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, playerMessage, ...props }) {
        if (playerMessage) {
          return props.open && (
            <PlayerFeedback key={id} message={playerMessage} error={props.variant === 'destructive'}
              onOpenChange={props.onOpenChange} />
          )
        }
        return (
          <Toast key={id} {...props}>
            <div className="grid min-w-0 flex-1 gap-0.5">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && <ToastDescription>{description}</ToastDescription>}
            </div>
            {action}
            <ToastClose aria-label="Dismiss notification" />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
