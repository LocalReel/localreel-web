import { useState } from 'react'
import { ChevronDown, Layers, Play, Settings2, Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from '@/components/ui/toast'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ToastProvider as AppToastProvider, ConfirmProvider, useConfirm, useToast } from '@/ui/Feedback'

/** The app's own toast context, exercised the way a page exercises it. */
function AppToastProbe() {
  const toast = useToast()
  return (
    <Button data-spike="app-toast" variant="outline" onClick={() => toast.push('From useToast', 'success')}>
      <Sparkles /> App toast
    </Button>
  )
}

/** The app's own confirmation context, for the alertdialog contract. */
function AppConfirmProbe() {
  const confirm = useConfirm()
  const [result, setResult] = useState<string>('none')

  const ask = async (danger: boolean) => {
    const answer = await confirm({
      title: danger ? 'Delete the thing?' : 'Save the thing?',
      body: danger ? 'This cannot be undone.' : 'It will replace the old one.',
      confirmLabel: danger ? 'Delete' : 'Save',
      cancelLabel: 'Cancel',
      danger,
    })
    setResult(answer ? 'confirmed' : 'cancelled')
  }

  return (
    <div className="flex items-center gap-2">
      <Button data-spike="confirm" variant="outline" onClick={() => void ask(false)}>
        App confirm
      </Button>
      <Button data-spike="confirm-danger" variant="destructive" onClick={() => void ask(true)}>
        App destructive
      </Button>
      <span data-spike="confirm-result" className="text-xs text-muted-foreground">
        {result}
      </span>
    </div>
  )
}

/**
 * The CSP spike surface, served at `/__ui` from a production build.
 *
 * Each block exercises a component family that reaches for something a strict
 * `style-src` controls at runtime — scroll locking behind the dialog and the
 * sheet, portal positioning behind the dropdown, select and tooltip. Opening
 * every block here is the whole test: the console must stay free of CSP
 * violations.
 *
 * This file and its route are temporary; they exist while the framework
 * decision is being proven and go away with the spike branch.
 */
export default function SpikePage() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [toastOpen, setToastOpen] = useState(false)

  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    setTheme(next)
  }

  return (
    <TooltipProvider>
      <ToastProvider swipeDirection="right">
        <main className="min-h-dvh bg-background p-8 text-foreground">
          <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div>
              <p className="text-xs uppercase tracking-[var(--tracking-kicker)] text-muted-foreground">
                CSP spike
              </p>
              <h1 className="font-[family-name:var(--font-display)] text-3xl">
                Component stack probe
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={flip}>
                <Settings2 /> Theme: {theme}
              </Button>
              <Button data-spike="toast" onClick={() => setToastOpen(true)}>
                <Sparkles /> Toast
              </Button>
              <AppToastProvider>
                <AppToastProbe />
              </AppToastProvider>
              <ConfirmProvider>
                <AppConfirmProbe />
              </ConfirmProvider>
            </div>
          </header>

          <div className="grid gap-8 md:grid-cols-2">
            <section className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-1 text-lg">Buttons</h2>
              <p className="mb-4 text-sm text-muted-foreground">
                Variants map onto the house accent, not a second palette.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button>
                  <Play /> Primary
                </Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive">Danger</Button>
                <Button disabled>Disabled</Button>
              </div>
            </section>

            <section className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-1 text-lg">Dialog</h2>
              <p className="mb-4 text-sm text-muted-foreground">
                Focus trap and background scroll lock, both of which need an injected style.
              </p>
              <Dialog>
                <DialogTrigger asChild>
                  <Button data-spike="dialog" variant="outline">
                    <Layers /> Open dialog
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>A dialog under the nonce policy</DialogTitle>
                    <DialogDescription>
                      Scroll the page behind this overlay: it must not move. Tab through: focus must
                      stay inside.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost">Cancel</Button>
                    <Button>Confirm</Button>
                  </div>
                </DialogContent>
              </Dialog>
            </section>

            <section className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-1 text-lg">Sheet</h2>
              <p className="mb-4 text-sm text-muted-foreground">
                The bottom sheet the phone layouts use.
              </p>
              <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                <SheetTrigger asChild>
                  <Button data-spike="sheet" variant="outline">
                    Open bottom sheet
                  </Button>
                </SheetTrigger>
                <SheetContent side="bottom">
                  <SheetHeader>
                    <SheetTitle>Bottom sheet</SheetTitle>
                    <SheetDescription>Drag-free on desktop; the lock still applies.</SheetDescription>
                  </SheetHeader>
                  <div className="p-6 pt-4">
                    <Button onClick={() => setSheetOpen(false)}>Close</Button>
                  </div>
                </SheetContent>
              </Sheet>
            </section>

            <section className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-1 text-lg">Dropdown, select, tooltip</h2>
              <p className="mb-4 text-sm text-muted-foreground">
                Three portalled surfaces that position themselves at runtime.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button data-spike="menu" variant="outline">
                      Menu <ChevronDown />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuLabel>Sort</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem>Recently added</DropdownMenuItem>
                    <DropdownMenuItem>Title</DropdownMenuItem>
                    <DropdownMenuItem>Duration</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Select defaultValue="all">
                  <SelectTrigger data-spike="select" className="w-40">
                    <SelectValue placeholder="Filter" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Everything</SelectItem>
                    <SelectItem value="movies">Movies</SelectItem>
                    <SelectItem value="shows">Shows</SelectItem>
                  </SelectContent>
                </Select>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button data-spike="tooltip" variant="ghost">
                      Hover me
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>A portalled tooltip</TooltipContent>
                </Tooltip>
              </div>
            </section>
          </div>

          <Toast open={toastOpen} onOpenChange={setToastOpen}>
            <ToastTitle>A toast from Radix</ToastTitle>
            <ToastDescription>Styled by utilities; no injected stylesheet.</ToastDescription>
            <ToastClose />
          </Toast>
          <ToastViewport />
        </main>
      </ToastProvider>
    </TooltipProvider>
  )
}